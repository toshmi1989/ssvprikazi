# Деплой на платформу (/opt/platform)

Slug проекта: **prikaz** → адрес `https://prikaz.testuchun.uz`. Если хотите другой поддомен, замените `prikaz` во всех командах
и в `projects-entry.json` (латиница, цифры, дефис; не должен совпадать с murojat, kasbiy, uzi, dmed, zadachi, flu, otchet, dmd, otalor).

Что нужно знать об устройстве проекта:
- Один веб-сервис `web` (Next.js), порт внутри контейнера 3000, порты наружу не публикуются.
- База данных — PGlite внутри приложения. **Отдельный Postgres не нужен.** Всё хранится в `./data` (в `.gitignore`).
- Контейнер работает не от root: от root стартует только entrypoint, чтобы выдать права на `./data`, потом `setpriv` переключает на `node`.
- `GET /healthz` без авторизации: `200 ok`, при недоступной базе `503`. Всё остальное закрыто паролем.
- Приложение **не запустится в рабочем виде, пока не заданы `APP_PASSWORD` и `SESSION_SECRET`**: без них все страницы отвечают 503.

`manage.py` не трогаем и не заменяем. `manage.py render` вручную перед deploy не запускаем.

## 0. Проверки до начала (вывод пришлите мне)

```bash
df -h /                         # на диске ~84% занято: образ весит порядка 250-300 МБ
docker system df
ls /opt/platform/projects
curl -sI "https://lex.uz/ru/search/nat?actnum=477" | head -1   # проверка: пускает ли lex.uz сервер в Германии
```
Если `lex.uz` отвечает не 200, приложение работает, но проверка ссылок по lex.uz будет сообщать «не проверено».

## 1. DNS
Создайте A-запись `prikaz.testuchun.uz → 91.98.226.108` (если у `*.testuchun.uz` нет wildcard-записи).

## 2. Доступ сервера к репозиторию
Если репозиторий приватный (в `projects-entry.json` стоит SSH-адрес с алиасом `github-prikaz`), по вашей схеме:
1. Создайте deploy-ключ: `ssh-keygen -t ed25519 -f ~/.ssh/prikaz_deploy -N ""`
2. Добавьте публичный ключ (`cat ~/.ssh/prikaz_deploy.pub`) в GitHub: репозиторий `toshmi1989/ssvprikazi` → Settings → Deploy keys (только чтение).
3. Добавьте в `~/.ssh/config`:
   ```
   Host github-prikaz
     HostName github.com
     User git
     IdentityFile ~/.ssh/prikaz_deploy
     IdentitiesOnly yes
   ```
4. Проверка: `ssh -T git@github-prikaz` (должно ответить приветствием GitHub).

Если репозиторий публичный, в записи используйте `https://github.com/toshmi1989/ssvprikazi.git`.

## 3. Запись в projects.json
1. Сделайте копию: `cp /opt/platform/projects.json /opt/platform/projects.json.bak`
2. Добавьте объект из `deploy/platform/projects-entry.json` в массив проектов **вручную**, не перезаписывая файл целиком, и проверьте синтаксис:
   `python3 -c "import json;json.load(open('/opt/platform/projects.json'));print('ok')"`

## 4. Клонирование и .env
```bash
git clone -b main git@github-prikaz:toshmi1989/ssvprikazi.git /opt/platform/projects/prikaz
cd /opt/platform/projects/prikaz
cp .env.example .env
chmod 600 .env
```
Заполните `.env` (обязательные: `APP_PASSWORD`, `SESSION_SECRET`):
```bash
# сгенерировать секрет для сессий
openssl rand -hex 32
# затем
nano .env
```
Секреты и пароль мне присылать не нужно, при выводе маскируйте.

## 5. Деплой
```bash
cd /opt/platform
python3 manage.py deploy prikaz
```

## 6. Проверка
```bash
docker ps --filter name=prikaz
docker inspect --format '{{.State.Health.Status}}' prikaz        # ждём healthy (до ~40 секунд)
docker logs prikaz --tail 30
curl -s https://prikaz.testuchun.uz/healthz                        # ok
curl -sI https://prikaz.testuchun.uz/ | head -3                    # 307 на /login
docker exec prikaz id                                              # uid=1000(node), не root
ls -la /opt/platform/projects/prikaz/data                          # владелец uid 1000, внутри каталог pg/
```
Откройте `https://prikaz.testuchun.uz`, войдите паролем, на главной должно быть «5 документов, 2514 абзацев»
(исходная регуляторика загружается сама при первом запуске, около 4 секунд). Затем в «Настройках» введите API-ключ Anthropic и выберите модель.

## 7. Обновление
```bash
cd /opt/platform && python3 manage.py deploy prikaz
```
Данные в `./data` при пересборке сохраняются.

## 8. Резервная копия и откат
Базу нельзя копировать на лету: останавливайте контейнер на время копирования.
```bash
docker stop prikaz
tar czf ~/prikaz-data-$(date +%F).tgz -C /opt/platform/projects/prikaz data
docker start prikaz
```
Откат кода: в `/opt/platform/projects/prikaz` выполните `git log --oneline -5`, затем `git checkout <коммит>`
и `python3 manage.py deploy prikaz`. После отката верните ветку: `git checkout main`.

## 9. Если что-то не так
| Симптом | Причина и что делать |
|---|---|
| Страницы отвечают `503 Не настроено…` | Пусты `APP_PASSWORD` / `SESSION_SECRET` в `.env`; заполните и перезапустите: `docker restart prikaz` |
| `unhealthy` | `docker logs prikaz --tail 50`; чаще всего нет прав на `./data` (проверьте владельца) |
| Не пускает логин, «Слишком много попыток» | 5 неудач за 15 минут с одного адреса; подождите или `docker restart prikaz` |
| Проверка ссылок «не проверено» | lex.uz недоступен с сервера (см. шаг 0) |
| Нет места | `docker system df`, `docker image prune -f` (удаляет только неиспользуемые образы) |

Одновременно запускать два процесса на одном `./data` нельзя (база открывается одним процессом).
