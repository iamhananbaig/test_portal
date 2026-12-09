# Deploying Test Portal with Docker + Cloudflare Tunnel

Same layout as ifrs16, except the database: the VM's native MySQL is reached over TCP, and the app is exposed through a Cloudflare Tunnel. Nothing listens on a public port. The app is published on `127.0.0.1:5053` only, so it doesn't clash with the VM's other apps.

```
browser ──https──> Cloudflare ──tunnel──> cloudflared ──> 127.0.0.1:5053 / web:80
                                                            web        (nginx: React app, /storage images, /api → app)
                                                            app        (PHP-FPM 8.4, Laravel) ──TCP──> MySQL
                                                            queue      (sends invitation / reminder emails)
                                                            scheduler  (expires + auto-submits overdue tests, reminders)
```

- **Database:**
  - **Prod (native MySQL):** the containers connect to `host.docker.internal:3306`, the VM's Docker bridge address (`172.17.0.1`). MySQL must listen there and allow the user from Docker's addresses. See [MySQL over TCP](#mysql-over-tcp-one-time).
  - Why not the unix socket: a mounted socket directory goes stale whenever MySQL restarts (systemd recreates `/var/run/mysqld`), and the containers lose the database until they're restarted. TCP reconnects by itself.
  - **Dev (MySQL in a container):** add `docker-compose.mysql-container.yml`. The containers join the MySQL container's network and connect over TCP by its name. See [Dev machine](#dev-machine-mysql-in-a-container).
- **Volume:** `test-portal_storage` holds uploaded question and answer images. Back it up with the database.
- **Migrations:** they run when the `app` container starts, if `RUN_MIGRATIONS=true`.
- **Seeders:** they never run in Docker. They reset the admin password and add demo data. Create users with `app:create-admin`.

## 1. Prepare

```bash
git clone <repo> /opt/test_portal && cd /opt/test_portal
cp .env.docker.example .env
```

Fill in `.env`:

- **Keys:**
  - `APP_KEY`: `echo "base64:$(openssl rand -base64 32)"`
  - `JWT_SECRET`: `openssl rand -base64 48`
  - Keep both keys stable. Changing `JWT_SECRET` signs everyone out.
- **Database:**
  - Keep `DB_HOST=host.docker.internal` and `DB_PORT=3306`.
  - `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD`: the account must be allowed from `'172.%'` (Docker's addresses). Create one if needed:
    ```sql
    CREATE DATABASE test_portal CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
    CREATE USER 'testportal'@'172.%' IDENTIFIED BY '…';
    GRANT ALL ON test_portal.* TO 'testportal'@'172.%';
    ```
  - MySQL must listen on the Docker bridge. Do [MySQL over TCP](#mysql-over-tcp-one-time) once per VM.
- **Public URL:** set `APP_URL` to the public `https://` hostname. Candidate email links use it.
- **Timezone:** `APP_TIMEZONE=Asia/Karachi` (a tz database name, not an offset). Emails show times in it, and MySQL connections use the same offset. The web pages show each user's own local time either way. Changing it later shifts the meaning of times already stored, so set it before real use.
- **Mail:** fill in the `MAIL_*` settings. With `MAIL_MAILER=log`, emails only go to the log.

### MySQL over TCP (one-time)

1. **Listen on the Docker bridge as well as localhost.** In `/etc/mysql/mysql.conf.d/mysqld.cnf` (Debian/Ubuntu) or `/etc/my.cnf.d/mysql-server.cnf` (RHEL family), under `[mysqld]`:
   ```ini
   bind-address = 127.0.0.1,172.17.0.1
   ```
   This needs MySQL 8.0.13 or later. Check the bridge address with `ip -4 addr show docker0`. Port 3306 still isn't reachable from outside the VM.
2. **Start MySQL after Docker,** so `172.17.0.1` exists when MySQL binds to it at boot:
   ```bash
   sudo systemctl edit mysql        # "mysqld" on RHEL family; add the two lines below
   ```
   ```ini
   [Unit]
   After=docker.service
   ```
3. **Restart MySQL and check:**
   ```bash
   sudo systemctl restart mysql
   sudo ss -ltnp | grep 3306                     # 127.0.0.1:3306 and 172.17.0.1:3306
   ```
4. **Allow the user from Docker** (an existing `'user'@'localhost'` account doesn't cover containers):
   ```sql
   CREATE USER 'testportal'@'172.%' IDENTIFIED BY '…';
   GRANT ALL ON test_portal.* TO 'testportal'@'172.%';
   ```
5. **Firewall:** if `ufw`/`firewalld` is on, allow 3306 from Docker only, e.g. `sudo ufw allow from 172.16.0.0/12 to any port 3306 proto tcp`.

## 2. Back up, then start

```bash
mysqldump --single-transaction -u root -p test_portal | gzip > ~/test_portal_$(date +%F).sql.gz   # if the database exists

docker compose build
docker compose up -d --wait
docker compose logs app | tail -20                          # migrations, then "ready to handle connections"
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:5053/up    # 200
docker compose exec app php artisan app:create-admin you@company.com --name="Your Name"   # prompts for a password
```

`app:create-admin` also resets an existing account to an active admin, so you can use it if you're locked out.

## 3. Cloudflare Tunnel

In Cloudflare **Zero Trust → Networks → Tunnels**, pick one of these.

**A. cloudflared already runs on the VM** (natively, for other apps):

1. Open that tunnel and go to *Public hostnames* → *Add*.
2. Set the hostname (e.g. `tests.example.com`) and the service **`http://localhost:5053`**.

If that tunnel uses a local `config.yml` instead of the dashboard, add this before the catch-all rule, then restart cloudflared:

```yaml
ingress:
  - hostname: tests.example.com
    service: http://localhost:5053
  # ... existing rules ...
  - service: http_status:404
```

**B. A new tunnel for this app, run in this stack:**

1. Choose *Create a tunnel* → *Cloudflared*.
2. Copy the token into `CLOUDFLARE_TUNNEL_TOKEN` in `.env`.
3. Add a public hostname with the service **`http://web:80`**: the container name, not localhost.
4. Start it:
   ```bash
   docker compose --profile tunnel up -d
   docker compose logs cloudflared | tail      # "Registered tunnel connection"
   ```

With option B, use `--profile tunnel` on every later `up`.

Candidates open the test link without signing in, so **don't** put Zero Trust Access in front of the whole hostname. To add a second gate for staff, protect only `/admin*` with an Access application.

## Dev machine (MySQL in a container)

On this machine, MySQL runs in the `mysql8` container, which publishes on `127.0.0.1:3306`. Containers can't reach that address, so they join its Docker network instead. In `.env`, set:

```ini
COMPOSE_FILE=docker-compose.yml:docker-compose.mysql-container.yml
DB_HOST=mysql8
MYSQL_DOCKER_NETWORK=mess-soft_internal
```

Find a container's networks with `docker inspect mysql8 --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}} {{end}}'`. The default `bridge` network can't be joined by name. If MySQL is only on `bridge`, create a network for it:

```bash
docker network create mysql
docker network connect mysql mysql8
```

The MySQL user must be allowed from the Docker network, e.g. `'user'@'%'`.

`docker compose …` then works exactly as on prod. For day-to-day coding, the non-Docker setup still works (`composer dev` + `npm run dev`, see `docs/setup.md`).

## Coming from the old Docker setup

The old stack had these differences:

- It bundled its own `db` container.
- It joined `npm_network` for Nginx Proxy Manager.
- It ran `db:seed` on every start, which reset **admin@test.com to the password `password`**.

To switch over:

1. **Database:** if the old `db` container held real data, dump it and load it into the native MySQL first:
   ```bash
   docker compose exec db mysqldump -u root -p<root pw> test_portal > old.sql
   mysql -u root -p test_portal < old.sql
   ```
2. **Stop the old stack:** run `docker compose down` from the old checkout. Don't use `-v` yet.
3. **Images:** the `test-portal_storage` volume (uploaded images) has the same name and layout, so the new stack reuses it.
4. **Admin password:** sign in and change the password of `admin@test.com`, or deactivate it once you've created your own admin.

## Switching an existing install from the socket to TCP

1. Do [MySQL over TCP](#mysql-over-tcp-one-time) on the VM.
2. In `.env`: delete `MYSQL_SOCKET_DIR` and `DB_SOCKET`, and set `DB_HOST=host.docker.internal`.
3. `git pull && docker compose up -d --wait` recreates the containers without the socket mount.
4. Check: `docker compose exec app php artisan db:show` lists the database.

## Updating

```bash
cd /opt/test_portal
mysqldump --single-transaction -u root -p test_portal | gzip > ~/test_portal_$(date +%F).sql.gz
git pull
docker compose build
docker compose up -d --wait            # add --profile tunnel if cloudflared runs in this stack
```

## Backups

```bash
# database (native MySQL), e.g. a daily cron
mysqldump --single-transaction -u root -p<pw> test_portal | gzip > /backups/test_portal_$(date +%F).sql.gz
# uploaded images volume
docker run --rm -v test-portal_storage:/s -v /backups:/b alpine tar czf /b/test_portal_storage_$(date +%F).tar.gz -C /s app
```

## Everyday commands

| | |
|---|---|
| Status | `docker compose ps` |
| Logs | `docker compose logs -f app web queue scheduler` |
| Laravel command | `docker compose exec app php artisan <command>` |
| Restart | `docker compose restart` |
| Stop | `docker compose down` (never `-v`: it deletes the images volume) |
| Start fresh | `docker compose exec app php artisan app:purge-data` (back up first; keeps only question bank, users, audit log) |

## Deleting old test data

`app:purge-data` deletes everything except the question bank and users: every test with its issued questions, answers and answer images, results and tab-switch logs; all people (candidates and employees) with their employee-ID history and CVs; test profiles; the department / designation lists; and queued emails. The audit log is kept, with an entry for the purge. It shows the counts and asks you to type `DELETE` first.

```bash
mysqldump --single-transaction -u root -p test_portal | gzip > ~/test_portal_before_purge_$(date +%F).sql.gz
docker compose exec app php artisan app:purge-data
```

## Troubleshooting

- **The app keeps "Waiting for database"** (`docker compose logs app`):
  - MySQL isn't listening on the bridge: `sudo ss -ltnp | grep 3306` must show `172.17.0.1:3306`.
  - The user isn't allowed from Docker: `Access denied for 'user'@'172.x.x.x'` means create it for `'172.%'`.
  - A firewall drops it: test from a container with `docker compose exec app php -r 'new PDO("mysql:host=host.docker.internal;port=3306", getenv("DB_USERNAME"), getenv("DB_PASSWORD")); echo "ok\n";'`.
- **MySQL won't start after a reboot** (`Can't start server: Bind on TCP/IP port`): it started before Docker created `172.17.0.1`. Add the `After=docker.service` drop-in from [MySQL over TCP](#mysql-over-tcp-one-time).
- **You changed `.env`:** run `docker compose up -d`. The containers re-cache config on start.
- **Emails don't arrive:**
  - Check that `MAIL_MAILER` isn't `log`.
  - Read `docker compose logs queue` for the error.
- **Tests never expire or auto-submit:** the `scheduler` container isn't running. Check `docker compose ps`.
- **502 from Cloudflare:** the tunnel's service URL is wrong. Use `http://localhost:5053` for native cloudflared, or `http://web:80` for the one in this stack.
