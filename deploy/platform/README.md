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
Репозиторий публичный, deploy-ключ не нужен: в записи используется HTTPS-адрес
`https://github.com/toshmi1989/ssvprikazi.git`. Если когда-нибудь сделаете его приватным, замените `repo` на SSH-адрес
с алиасом вашей схемы (`git@github-prikaz:toshmi1989/ssvprikazi.git`) и добавьте deploy-ключ в Settings → Deploy keys.

## 3. Клонирование
```bash
git clone -b main https://github.com/toshmi1989/ssvprikazi.git /opt/platform/projects/prikaz
```

## 4. Запись в projects.json и .env
`projects.json` — объект, проекты лежат в массиве `projects`. Запись добавляется скриптом с резервной копией и проверкой, что slug свободен:
```bash
cd /opt/platform
cp projects.json projects.json.bak
python3 - <<'PY'
import json
p = '/opt/platform/projects.json'
d = json.load(open(p, encoding='utf-8'))
e = json.load(open('/opt/platform/projects/prikaz/deploy/platform/projects-entry.json', encoding='utf-8'))
assert all(x.get('slug') != e['slug'] for x in d['projects']), 'slug уже занят'
d['projects'].append(e)
with open(p, 'w', encoding='utf-8') as f:
    json.dump(d, f, ensure_ascii=False, indent=1)
    f.write('\n')
PY
diff projects.json.bak projects.json | head -40
```
В выводе `diff` должна быть только добавленная запись `prikaz`. Если файл переформатировался целиком, отметьте это: сравните
`diff projects.json.bak projects.json | wc -l`; при большом числе строк восстановите `cp projects.json.bak projects.json`
и добавьте запись вручную.

Файл `.env` (обязательные: `APP_PASSWORD`, `SESSION_SECRET`). Пароль вводится скрыто и в историю команд не попадает.
Не используйте в пароле пробелы, кавычки, `#` и `$`: docker compose читает их особым образом.
```bash
cd /opt/platform/projects/prikaz
cp .env.example .env && chmod 600 .env
python3 - <<'PY'
import getpass, re, secrets
s = open('.env').read()
pw = getpass.getpass('Пароль входа в приложение: ')
s = re.sub(r'(?m)^APP_PASSWORD=.*$', lambda m: 'APP_PASSWORD=' + pw, s)
s = re.sub(r'(?m)^SESSION_SECRET=.*$', lambda m: 'SESSION_SECRET=' + secrets.token_hex(32), s)
open('.env', 'w').write(s)
PY
grep -E '^(APP_PASSWORD|SESSION_SECRET)=' .env | sed 's/=.*/=<заполнено>/'
```
Последняя команда покажет только имена, значения не печатает.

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

## 10. Тил интерфейса
Интерфейс ва ИИ жавоблари ўзбек тилида (кирилл). Тилни ўзгартириш: ИИ учун `MENTOR` матнидаги «ЯЗЫК» бандини (`src/lib/ai.ts`), интерфейс учун эса компонентлардаги матнларни таҳрирланг.

## 11. Узун ҳужжатлар
Яратиш: план → бўлимма-бўлим ёзиш. Рецензия: ҳужжат харитаси + дастур текшируви + ҳар бир бўлим учун меъёр. Режа ва тузилма «Тузилма» ойнасида кўринади. Схема ўзгаришлари (`section_label`, `coverage`) база очилганда автоматик қўшилади.
