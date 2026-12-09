# Deploying Test Portal with Docker + Cloudflare Tunnel

Same layout as ifrs16: the VM's native MySQL is reached through its unix socket, and the app is exposed through a Cloudflare Tunnel. Nothing listens on a public port. The app is published on `127.0.0.1:5053` only, so it doesn't clash with the VM's other apps.

```
browser ──https──> Cloudflare ──tunnel──> cloudflared ──> 127.0.0.1:5053 / web:80
                                                            web        (nginx: React app, /storage images, /api → app)
                                                            app        (PHP-FPM 8.4, Laravel) ──unix socket──> MySQL
                                                            queue      (sends invitation / reminder emails)
                                                            scheduler  (expires + auto-submits overdue tests, reminders)
```

- **Database:**
  - **Prod (native MySQL):** the socket directory is mounted into the containers. MySQL needs no `bind-address` or grant changes, because a user allowed from `localhost` works.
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
  - Find the socket with `mysql -u root -p -e "select @@socket"`:
    - `/var/run/mysqld/mysqld.sock` (Debian/Ubuntu): set `MYSQL_SOCKET_DIR=/var/run/mysqld` and `DB_SOCKET=/var/run/mysqld/mysqld.sock`.
    - `/var/lib/mysql/mysql.sock` (RHEL family): set `MYSQL_SOCKET_DIR=/var/lib/mysql` and `DB_SOCKET=/var/run/mysqld/mysql.sock`.
    - `DB_SOCKET` is the path *inside* the container. The directory is always mounted at `/var/run/mysqld`.
  - `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD`: create a dedicated account if you don't have one:
    ```sql
    CREATE DATABASE test_portal CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
    CREATE USER 'testportal'@'localhost' IDENTIFIED BY '…';
    GRANT ALL ON test_portal.* TO 'testportal'@'localhost';
    ```
- **Public URL:** set `APP_URL` to the public `https://` hostname. Candidate email links use it.
- **Mail:** fill in the `MAIL_*` settings. With `MAIL_MAILER=log`, emails only go to the log.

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

On this machine, MySQL runs in the `mysql8` container, which publishes on `127.0.0.1:3306`. Containers can't reach that address, so they join its Docker network instead. In `.env`, comment out the two socket lines and set:

```ini
COMPOSE_FILE=docker-compose.yml:docker-compose.mysql-container.yml
DB_SOCKET=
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

## Troubleshooting

- **The app keeps "Waiting for database"** (`docker compose logs app`):
  - Either `MYSQL_SOCKET_DIR`/`DB_SOCKET` is wrong, or the user lacks access from `localhost`.
  - Test it on the VM: `mysql -u <DB_USERNAME> -p -S <socket> <DB_DATABASE>`.
- **SELinux (RHEL family) blocks the socket mount:**
  - Don't relabel MySQL's own directory with `:z`. Use TCP instead: set `DB_SOCKET=` (empty) and `DB_HOST=host.docker.internal`.
  - Make MySQL listen on the Docker bridge: `bind-address = 127.0.0.1,172.17.0.1`.
  - Create the user for `'172.%'`.
- **You changed `.env`:** run `docker compose up -d`. The containers re-cache config on start.
- **Emails don't arrive:**
  - Check that `MAIL_MAILER` isn't `log`.
  - Read `docker compose logs queue` for the error.
- **Tests never expire or auto-submit:** the `scheduler` container isn't running. Check `docker compose ps`.
- **502 from Cloudflare:** the tunnel's service URL is wrong. Use `http://localhost:5053` for native cloudflared, or `http://web:80` for the one in this stack.
