# Torn Blackjack Telemetry & Customization Suite

Клиент-серверная система для пассивного сбора статистики, расчёта оптимальной стратегии (Early Surrender / 6-Card Charlie), управления банкроллом и кастомизации интерфейса Блэкджека в Torn.

## Архитектура
- **Client (`torn-bj-suite.user.js`)**: Tampermonkey-скрипт (Chromium). Пассивный, Sentry-safe перехват `XMLHttpRequest` (`sid=blackjackData`), локальная изоляция профилей по `account_tag`, калькулятор динамического дефицита, трекер токенов и рефиллов, декларативный аудио-движок (Shuffle Bag + контроль наложения) и SVG-оверлей.
- **Edge API (`torn-bj-worker/`)**: Бессерверный прокси на Cloudflare Workers с защитой по `X-Api-Key`.
- **Database (Neon PostgreSQL)**: Хранение истории рук (`hands`), состояния прогрессии (`accounts`) и событий рефилла (`token_events`) с дедупликацией по `(account_tag, torn_game_id)`.
- **Asset Pipeline (`build_deck.py`, `trim_sfx.ps1`)**: Автоматическая детекция и нарезка сетки 5×3 в 2× Retina WebP-спрайты (Pillow) + пакетная нормализация и обрезка аудио до 5s (FFmpeg).

## Безопасность
Скрипт работает строго в режиме `read-only` (без автокликов и автозаполнения полей). Секреты БД и API-ключ хранятся в Cloudflare Secrets и локальной копии Tampermonkey.