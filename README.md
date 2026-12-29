# НГ 2027

Мобильный планировщик вечеринки с гостями, задачами, покупками, пожеланиями, ролями и общим счётом.

[Открыть на GitHub Pages](https://tw3nyy.github.io/ng-2027/)

## Сборка

```sh
npm ci
npm run build
```

Сборка интерфейса появляется в `pages-dist/`. GitHub Pages публикует готовые файлы из `docs/` ветки `main`. После правок обновите содержимое `docs/` результатом сборки и сохраните пустой файл `docs/.nojekyll`.

Код интерфейса находится в `app/planner.tsx` и `pages-client/`. Маршруты API и схема D1 находятся в `app/api/` и `db/`. Существующий API на ChatGPT Sites использует Cloudflare D1 для общего плана и R2 для фотографий. Адрес API задан в `pages-client/main.tsx`. Для запросов с GitHub Pages серверу нужны `PAGES_SITE_ORIGIN` и секрет `PARTY_INVITE_CODE`. Код приглашения выдаёт организатор.
