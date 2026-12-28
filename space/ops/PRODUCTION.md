# Maintaining the Flowsee production site

## Fixed paths

| Path | Purpose |
| --- | --- |
| `/var/www/flowsee-main` | Git checkout of the site; running Artisan in this folder does not necessarily connect to the active database. |
| `/var/www/flowsee-live` | Symlink to the `public` folder of the active site release |
| `/var/www/flowsee-releases` | Published releases; manual edits in these folders are lost on the next deployment. |
| `/var/www/flowsee-shared/.env` | Production site settings |
| `/var/www/flowsee-shared/database/database.sqlite` | Current site database |
| `/var/www/flowsee-shared/storage` | Shared site files, logs and cache |
| `/opt/flowsee-deploy/deploy.py` | Installed deployment script run by the webhook |
| `/var/www/flowsee-studio` | The Studio React and Node application |

Changing `APP_ENV` does not change the database path or the site release in the checkout. Check the active settings from the booted Laravel in the release; configuration may be cached.

## Normal deployment

Merge the change in GitHub and check the result of the **Deploy to Server** workflow.
This process runs migrations and the dedicated seeders with PHP 8.4 and the shared environment.
No manual Composer, migrate or db:seed run in the checkout is needed for a normal deployment.

The installed script under `/opt` is separate from the `ops/deploy.py` file in the repository. Changes to the script itself must be transferred to the installed version before relying on its new behavior; `git pull` alone does not change that file. Back up the previous version when transferring.

## Read-only checks

These commands can be run from any folder:

```bash
readlink -f /var/www/flowsee-live
curl -sS -o /dev/null -w 'HTTP %{http_code}\n' https://flowsee.ir/
curl -fsS https://flowsee.ir/deployment.txt
grep -E 'production\.ERROR' /var/www/flowsee-shared/storage/logs/laravel.log | tail -n 3
```

HTTP 200 only proves that that single request succeeded. Compare the log message time with the request time; old errors remain in the file. Homepage, blog and article health must be checked separately.

For migration status:

```bash
cd "$(dirname "$(readlink -f /var/www/flowsee-live)")" || exit
runuser -u www-data -- /usr/bin/php8.4 artisan migrate:status
```

## Homepage services page error

In older versions, the `flowsee.home.services` cache was passed to the view without a type check. An incompatible string value can raise the error `Attempt to read property "is_highlighted" on string`.
The fixed version reads the services list directly from the database.
Until the fix is deployed, delete only that key:

```bash
cd "$(dirname "$(readlink -f /var/www/flowsee-live)")" || exit
runuser -u www-data -- /usr/bin/php8.4 artisan cache:forget flowsee.home.services
```

## Site and Studio data

Articles, portfolio items and site messages live in the Laravel database.
The site admin sections in Studio use the main site API, including
`https://flowsee.ir/api/studio/site-content/blog`.
Internal Studio user and task data is stored in that application's own backend; the Studio JSON file is not the site's SQLite file.

`VITE_MAIN_API_URL=https://flowsee.ir` is the Studio build-time setting.
Writing it in a terminal alone does not save the `.env` file. Never commit environment files and real data to Git, and do not publish them in chat.

## Data-changing commands

`php artisan db:seed` without a class in this repository runs `DatabaseSeeder`, which deletes existing site records and leads; do not run it in production.
The article seeder is named `ProgrammingStackArticlesSeeder`, but re-running it returns same-named articles to their seed text. For day-to-day article edits, use the Studio panel.

## Static file cache

Add the `ops/nginx-cache.conf` file inside the domain's HTTPS block in nginx and run `nginx -t && systemctl reload nginx` once.
This file sets a one-year immutable cache for CSS, JS, images and fonts, and keeps HTML `no-cache`.
Without this setting, every visit downloads all files again.
