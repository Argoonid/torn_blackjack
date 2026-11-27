// wrangler.toml: compatibility_date = "2026-01-01", dependencies: "@neondatabase/serverless"
import { neon } from '@neondatabase/serverless';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Api-Key',
};

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders },
  });

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
    if (request.headers.get('X-Api-Key') !== env.API_KEY) return json({ error: 'unauthorized' }, 401);

    const sql = neon(env.DATABASE_URL);
    const url = new URL(request.url);

    try {
      // GET /state/:tag — загрузка состояния при открытии стола (синхронизация между устройствами)
      if (request.method === 'GET' && url.pathname.startsWith('/state/')) {
        const tag = decodeURIComponent(url.pathname.slice(7));
        await sql`INSERT INTO accounts (account_tag) VALUES (${tag}) ON CONFLICT DO NOTHING`;
        const [acc] = await sql`SELECT * FROM accounts WHERE account_tag = ${tag}`;
        return json(acc);
      }

      // POST /hand — запись завершённой руки + обновление дефицита и токенов
      if (request.method === 'POST' && url.pathname === '/hand') {
        const b = await request.json();
        await sql`INSERT INTO accounts (account_tag) VALUES (${b.account_tag}) ON CONFLICT DO NOTHING`;

        const inserted = await sql`
          INSERT INTO hands (
            account_tag, torn_game_id, bet_amount, basic_bet, current_pot,
            balance_before, balance_after, delta, result_raw, event_tag,
            player_hand, dealer_hand, player_score, dealer_score,
            splited, deck_shuffled, tokens_after
          ) VALUES (
            ${b.account_tag}, ${b.torn_game_id}, ${b.bet_amount}, ${b.basic_bet}, ${b.current_pot},
            ${b.balance_before}, ${b.balance_after}, ${b.delta}, ${b.result_raw}, ${b.event_tag},
            ${JSON.stringify(b.player_hand)}, ${JSON.stringify(b.dealer_hand)},
            ${b.player_score}, ${b.dealer_score}, ${b.splited}, ${b.deck_shuffled}, ${b.tokens_after}
          )
          ON CONFLICT (account_tag, torn_game_id) DO NOTHING
          RETURNING id
        `;

        if (inserted.length > 0) {
          await sql`
            UPDATE accounts SET
              current_deficit    = ${b.new_deficit},
              base_bet           = ${b.base_bet},
              bet_cap            = ${b.bet_cap},
              current_streak     = ${b.current_streak},
              max_lose_streak    = GREATEST(max_lose_streak, ${b.lose_streak_abs}),
              tokens_last        = ${b.tokens_after},
              tokens_spent_total = tokens_spent_total + 1,
              updated_at         = NOW()
            WHERE account_tag = ${b.account_tag}
          `;
        }
        return json({ ok: true, inserted: inserted.length > 0 });
      }

      // POST /token-event — фиксация рефилла / суточного сброса токенов
      if (request.method === 'POST' && url.pathname === '/token-event') {
        const b = await request.json();
        await sql`INSERT INTO accounts (account_tag) VALUES (${b.account_tag}) ON CONFLICT DO NOTHING`;
        await sql`
          INSERT INTO token_events (account_tag, event_type, tokens_before, tokens_after, tokens_added)
          VALUES (${b.account_tag}, ${b.event_type}, ${b.tokens_before}, ${b.tokens_after}, ${b.tokens_added})
        `;
        await sql`
          UPDATE accounts SET
            tokens_last   = ${b.tokens_after},
            refills_count = refills_count + 1,
            updated_at    = NOW()
          WHERE account_tag = ${b.account_tag}
        `;
        return json({ ok: true });
      }

      // POST /prefs — сохранение выбранной колоды/звуков/ручного сброса дефицита
      if (request.method === 'POST' && url.pathname === '/prefs') {
        const b = await request.json();
        await sql`
          UPDATE accounts SET
            active_deck      = COALESCE(${b.active_deck ?? null}, active_deck),
            active_soundpack = COALESCE(${b.active_soundpack ?? null}, active_soundpack),
            current_deficit  = COALESCE(${b.current_deficit ?? null}, current_deficit),
            base_bet         = COALESCE(${b.base_bet ?? null}, base_bet),
            updated_at       = NOW()
          WHERE account_tag = ${b.account_tag}
        `;
        return json({ ok: true });
      }

      return json({ error: 'not_found' }, 404);
    } catch (err) {
      return json({ error: err.message }, 500);
    }
  },
};