# cs348-project

SmartCart, a grocery budgeting web app for CS 348 (Fall 2026). The milestone reports are submitted on Learn; this repo holds the code.

## Repository layout

The repo is organised by component rather than by milestone: each milestone builds on the same database and app.

| Folder | Contents |
|---|---|
| `db/` | MySQL schema, sample data, reset script, the test queries with their output (`test-sample`, `test-production`, `test-edge`), and the production data scripts in `db/production/` |
| `backend/` | Node.js API server (Express + mysql2) |
| `frontend/` | Web interface (React + Vite 6) |

## Database setup (local MySQL)

Requires MySQL 8.0 or newer. We develop on MySQL 9.7 LTS.

### 1. Install and start MySQL

macOS (Homebrew):

```bash
brew install mysql@9.7
brew services start mysql@9.7
mysql_secure_installation   # answer "no" to VALIDATE PASSWORD, then set a root password
```
Windows:

On https://dev.mysql.com/downloads/mysql/:
1. Select Version: `9.7.4 LTS` and Select Operating System: `Microsoft Windows`
2. Download the Windows MSI Installer
3. In the wizard, when you get to the `Choose Setup Type` step, select `Typical`
4. Install
5. Once you are in the MySQL Server Configurator, proceed with the default options for `Data Directory` and `Type and Networking`
6. At the `Accounts and Roles` step, set a root password
7. Continue with defaults for the rest of the steps

On other platforms, install MySQL Community Server from https://dev.mysql.com/downloads/mysql/.

### 2. Create the database and app user (one time)

```bash
mysql -u root -p
```

```sql
CREATE DATABASE smartcart;
CREATE USER 'smartcart'@'localhost' IDENTIFIED BY 'smartcart_dev';
GRANT ALL PRIVILEGES ON smartcart.* TO 'smartcart'@'localhost';
EXIT;
```

### 3. Create the tables and load the sample data

```bash
./db/reset.sh
```

On Windows, run the shell scripts from WSL; see [Windows: running the shell scripts with WSL](#windows-running-the-shell-scripts-with-wsl).

Successful output:
```
Recreating database smartcart...
Creating tables...
Loading sample data...
+---------------------+------+
| tbl                 | rows |
+---------------------+------+
| StatCan             |    5 |
| StatCanPriceHistory |   11 |
| Product             |    5 |
| Vendor              |    3 |
| Sells               |   12 |
| PriceHistory        |    9 |
| User                |    2 |
| Basket              |    2 |
| BasketItem          |    5 |
+---------------------+------+
Done.
```

This drops and recreates every table, then loads the toy dataset. Run it again any time to get back to a clean state.
To use a different user/password, set `DB_USER` / `DB_PASSWORD` (and `DB_NAME`, `DB_HOST`) before running it.

| File | Contents |
|---|---|
| `db/schema.sql` | `CREATE TABLE` statements with keys, foreign keys and `CHECK` constraints |
| `db/sample-data.sql` | Hand-made sample rows (not real prices), plus test accounts `alice` and `bob` (passwords `alice-sample-pw`, `bob-sample-pw`, stored as bcrypt hashes) |
| `db/reset.sh` | Recreates the database, runs both files and prints a row count per table |
| `db/test-sample.sql` | One sample query per feature |
| `db/test-sample.out` | Output of `test-sample.sql` on the sample data |
| `db/test-edge.sql` | Adversarial tests (R14): two feature queries next to a plausible wrong version, on tiny instances where they disagree |
| `db/test-edge.out` | Output of `test-edge.sql` |

To regenerate `test-sample.out` after changing the queries or sample data (reset first: the sign-up query adds a user, and running it twice hits the unique username):

```bash
./db/reset.sh
MYSQL_PWD=smartcart_dev mysql -u smartcart smartcart -t -vvv --skip-comments < db/test-sample.sql > db/test-sample.out
./db/reset.sh
```

`test-edge.sql` builds its instances in temporary tables that hide the real ones for that session only, so it needs no reset and leaves the database unchanged:

```bash
MYSQL_PWD=smartcart_dev mysql -u smartcart smartcart -t -vvv --skip-comments < db/test-edge.sql > db/test-edge.out
```

To poke around: `mysql -u smartcart -p smartcart` (password `smartcart_dev`).

## Production database

The production database `smartcart_prod` holds real prices: about 5,800 products, 7,300 current prices and 4 million daily price records from 9 Toronto-area grocers, matched to Statistics Canada's national average prices. It uses the same `db/schema.sql` as the sample database, which stays untouched.

Sources:
- [Project Hammer](https://www.projecthammer.org/get-the-data.html): daily grocery prices scraped since February 2024 (`hammer-5-csv.zip`, about 540 MB zipped, 4 GB unzipped)
- [Statistics Canada table 18-10-0245-01](https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1810024501): monthly average retail prices for 110 food and household items, Canada-wide

Data credits:
- Grocery prices come from [Project Hammer](https://www.projecthammer.org/).
- Adapted from Statistics Canada, Table 18-10-0245-01 Monthly average retail prices for selected products, January 2017 to September 2026. This does not constitute an endorsement by Statistics Canada of this product.

The raw data is too big for the repo, so you download it and build the tables yourself. Building needs Python 3.9 or newer (standard library only) and about 5 GB of free disk space.

### 1. One-time MySQL setup (as root)

```sql
CREATE DATABASE smartcart_prod;
GRANT ALL PRIVILEGES ON smartcart_prod.* TO 'smartcart'@'localhost';
SET PERSIST local_infile = 1;   -- lets load.sh bulk-load CSV files
```

### 2. Download, build and load

```bash
db/production/download.sh            # into db/production/raw/ (git-ignored); resumes if interrupted
python3 db/production/build.py       # writes CSVs and build-report.txt to db/production/out/ (about 2 minutes)
db/production/load.sh                # recreates smartcart_prod and loads the CSVs (about 20 seconds)
```

On Windows, run these from WSL; see [Windows: running the shell scripts with WSL](#windows-running-the-shell-scripts-with-wsl).

To point the app at production data, set `DB_NAME=smartcart_prod` in `backend/.env`.

To regenerate `test-production.out`:

```bash
MYSQL_PWD=smartcart_dev mysql -u smartcart smartcart_prod -t -vvv --skip-comments < db/test-production.sql > db/test-production.out
```

### Query plans and timings (R-c)

`db/production/measure.sh` prints `EXPLAIN` and `EXPLAIN ANALYZE` for each feature query, and the median of 5 timed runs (after a warm-up), read from `performance_schema.events_statements_history` in the same session as the spec's appendix describes. It also runs the before/after index experiments. Each one creates an index, measures again, and then drops the index, except `ProductBrandCategoryIndex`: `db/schema.sql` creates it, so the script drops it first and keeps it afterwards. It needs one more grant as root:

```sql
GRANT SELECT ON performance_schema.* TO 'smartcart'@'localhost';
```

```bash
db/production/measure.sh > measurements.txt     # about 5 seconds
```

The script discards result rows and reads only its own session's timings. Printing rows to a terminal and picking up the app's queries were what made hand-timed runs vary so much.

### Concurrency (R11)

`db/production/race.mjs` runs two sessions that sign up the same username at the same time, without and with the `UNIQUE (username)` constraint, and prints each step, the final rows and the median timings. It drops the constraint for the first case and always restores it, and only adds and removes the test users `dana` and `erin`. It uses the backend's `mysql2`, so run `npm install` in `backend/` first:

```bash
node db/production/race.mjs     # about 25 seconds
```

`db/production/basket-race.mjs` sends 20 "+" clicks on the same basket item at once, each running the transaction from `backend/src/routes/basket.js`, first without and then with its `SELECT … FOR UPDATE` on the user's `Basket` row, and prints the final quantity of each run. It only adds and removes the test user `frank`:

```bash
node db/production/basket-race.mjs     # under a second
```

### How the data is cleaned

`build.py` makes these decisions; `build-report.txt` counts the rows affected by each one. The report for the 2026-11-14 snapshot is committed as `db/production/build-report.txt`.

- **Matching to StatCan.** Each product must match exactly one StatCan item (`Product.sid` is `NOT NULL`). `statcan_rules.csv` gives each item a name pattern, words to exclude and a category. Packaged items must also be within 10% of the StatCan package size; for example, "Butter, 454 grams" accepts 409–499 g. Listings that match no item, or more than one, are dropped.
- **Per-kilogram and per-unit items.** Produce and meat that StatCan prices per kilogram are stored as 1 kg, using the store's per-weight price. Items priced per unit (avocado, lemons) must be sold singly.
- **One product, many stores.** Listings with the same UPC become one `Product` with a `Sells` row per store, so the basket and compare features can price the same item at different stores.
- **Prices.** One price per product, store and day. The script skips multi-buy prices ("2/$7.00"), prices more than 3× away from that listing's median (Walmart sometimes shows $2.98 as $298), and prices far outside the StatCan benchmark. `Sells.price` is the latest price. Store listings with no price in the last 30 days are dropped.
- **StatCan.** Canada-wide rows only. `StatCan.price` and `reference_month` repeat the latest `StatCanPriceHistory` row.

| File | Contents |
|---|---|
| `db/production/download.sh` | Downloads both raw datasets |
| `db/production/build.py` | Cleans and matches the raw data, writes one CSV per table |
| `db/production/statcan_rules.csv` | Name patterns that match grocery listings to StatCan items |
| `db/production/load.sh` | Recreates `smartcart_prod` from `db/schema.sql` and bulk-loads the CSVs |
| `db/production/measure.sh` | Query plans, timings and before/after index experiments for each feature (R-c) |
| `db/production/race.mjs` | Two sessions signing up the same username, with and without the unique constraint (R11) |
| `db/production/basket-race.mjs` | Concurrent "+" clicks on one basket item, with and without `FOR UPDATE` (R11) |
| `db/production/build-report.txt` | `build.py`'s row counts for the 2026-11-14 snapshot (the numbers quoted in the report) |
| `db/test-production.sql` | The feature queries with production pids, including the saved basket on a temporary account; search results come 4 per page, as in the app |
| `db/test-production.out` | Output of `test-production.sql` on the production database |

## Windows: running the shell scripts with WSL

The scripts in `db/` (`reset.sh`, `production/download.sh`, `production/load.sh`) are bash scripts, so on Windows you run them in WSL (Windows Subsystem for Linux). Only the scripts run in Linux. MySQL, the repo and the app all stay on Windows: the scripts connect to your Windows MySQL over `127.0.0.1`, and the databases they create are ordinary databases on it, visible from Workbench and the app.

This needs Windows 11 22H2 or newer (run `winver` to check), for the mirrored networking in step 3.

### 1. Install Debian and make it the default distro

In PowerShell, run as Administrator:

```powershell
wsl --install -d Debian    # installs WSL too if it isn't there yet; reboot if asked
wsl --update               # mirrored networking needs WSL 2.0 or newer
```

When the Debian window opens for the first time, it asks for a Linux username and password. These are only for Debian (you type the password for `sudo`); they don't have to match your Windows login.

If Docker Desktop is installed, `wsl -l -v` also lists a `docker-desktop` distro. That is Docker's internal VM, and it can't run these scripts. If it is the default (marked `*`), a bare `wsl` command opens it instead of Debian, so make Debian the default:

```powershell
wsl --set-default Debian
wsl -l -v                  # Debian should have the *, and VERSION 2
```

Docker Desktop keeps working; it doesn't depend on the default distro.

### 2. Install the tools the scripts need (inside Debian)

Open Debian (Start menu → Debian, or run `wsl` in PowerShell) and run:

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl unzip python3 default-mysql-client
```

| Package | Used by |
|---|---|
| `curl`, `unzip` | `db/production/download.sh` |
| `python3` | `db/production/build.py` |
| `default-mysql-client` | the `mysql` command in `reset.sh`, `load.sh` and the test commands (Debian ships the MariaDB client under this name; it works with MySQL) |

Don't install a MySQL server in Debian; you use the one on Windows. You don't need git in Debian either, because the repo stays where Windows git cloned it.

Make the `mysql` command connect to Windows MySQL by default, so the commands in this README work unchanged:

```bash
printf '[client]\nhost=127.0.0.1\n' >> ~/.my.cnf
```

### 3. Let Debian reach MySQL on Windows (mirrored networking)

By default, `127.0.0.1` inside WSL is the Linux VM, not Windows. Mirrored networking makes it point at Windows. In PowerShell:

```powershell
notepad "$env:USERPROFILE\.wslconfig"
```

Let Notepad create the file if it asks, add these two lines (keep anything already there), and save:

```ini
[wsl2]
networkingMode=mirrored
```

Then restart WSL:

```powershell
wsl --shutdown
```

Check the connection from Debian:

```bash
MYSQL_PWD=smartcart_dev mysql -h 127.0.0.1 -u smartcart -e "SELECT VERSION(), @@local_infile"
```

This should print your Windows MySQL version. `@@local_infile` must be `1` before you run `load.sh`; if it is `0`, run the root setup in [Production database](#production-database).

### 4. Check the line endings of your clone (one time)

`.gitattributes` makes git check out the scripts, SQL and output files with Linux (LF) line endings. A clone made before `.gitattributes` was added may still have Windows (CRLF) endings, and then the scripts fail with `/usr/bin/env: 'bash\r': No such file or directory`. Check from Debian, in the repo folder:

```bash
head -1 db/reset.sh | od -c | tail -2
```

If the line ends in `\r  \n` instead of just `\n`, re-check out the files in PowerShell, in the repo folder. `git reset --hard` discards uncommitted changes, so commit or stash first if `git status` shows any:

```powershell
git status
git rm --cached -r -q .
git reset --hard
```

### 5. Run the scripts

Your Windows drives appear in Debian under `/mnt`; for example, `C:\Users\you\cs348-project` is `/mnt/c/Users/you/cs348-project`.

In VS Code, open a Debian terminal: click the **⌄** next to **+** in the terminal panel and choose **Debian (WSL)**. It opens in the repo folder. (Don't use the ▶ Run button or a PowerShell terminal; those run on Windows, without bash.) Then run the scripts as in the sections above:

```bash
bash db/reset.sh
bash db/production/download.sh
python3 db/production/build.py
bash db/production/load.sh
```

To check that you are in Debian and the tools are installed:

```bash
grep PRETTY_NAME /etc/os-release && which curl unzip python3 mysql
```

### Troubleshooting

| Symptom | Fix |
|---|---|
| `wsl` opens something without `apt`, or `wsl -l -v` lists only `docker-desktop` | Debian isn't installed or isn't the default; see step 1. Or open it by name: `wsl -d Debian` |
| `/usr/bin/env: 'bash\r': No such file or directory` | CRLF line endings; see step 4 |
| `Can't connect to MySQL server on '127.0.0.1'` | Mirrored networking isn't on (step 3), or MySQL isn't running on Windows (Services app → the MySQL service, e.g. `MySQL97` → Start) |
| `Can't connect to local server through socket` | The `mysql` command ran without `-h 127.0.0.1`; add the `~/.my.cnf` line from step 2 |
| `local_infile is OFF on the server` | Run `SET PERSIST local_infile = 1;` as root on the Windows MySQL |
| `mysql: command not found` | Install `default-mysql-client` (step 2), and check you are in Debian, not `docker-desktop` |

## Running the application

Requires Node.js 20 or newer, and the database from the steps above.

### Backend (Express + mysql2, port 3001)

```bash
cd backend
npm install
cp .env.example .env    # database settings and SESSION_SECRET; edit if yours differ
npm start               # or `npm run dev` to restart on file changes
```

Check it with `curl localhost:3001/api/health`, which should print `{"status":"ok","products":5}`.

Logins are kept in server memory, so restarting the backend logs everyone out. The sample accounts are `alice` / `alice-sample-pw` and `bob` / `bob-sample-pw`.

### Frontend (React + Vite 6, port 5173)

In a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:5173/shop. The Vite dev server forwards `/api` requests to the backend, so start the backend first. (The root URL still shows the Milestone 1 page.)

### Features currently supported

| Feature | Page | Where | API |
|---|---|---|---|
| 1. Search and filter groceries by name, brand and category | `/shop` | `backend/src/routes/products.js`, `frontend/src/pages/ShopPage.jsx` | `GET /api/products?q=&brand=&category=` |
| 2. Shopping basket: add/remove products, change quantities, see the estimated total at a chosen retailer | `/shop` | `backend/src/routes/basket.js`, `frontend/src/pages/ShopPage.jsx` | `POST /api/basket/quote` |
| 3. Receipt with a Canadian benchmark: itemized basket, total, each item's Statistics Canada average, and how far the basket is above or below the Canadian average | `/receipt` | `backend/src/routes/basket.js`, `frontend/src/pages/Receipt.jsx` | `POST /api/basket/receipt` |
| 4. Compare the basket across retailers, with the cheapest store and the lowest price per product highlighted | `/compare` | `backend/src/routes/compare.js`, `frontend/src/pages/ComparisonPage.jsx` | `POST /api/compare` |
| 5. User accounts: sign up (which also creates the user's one basket), log in, log out, delete account | — (pages in progress) | `backend/src/routes/auth.js`, `backend/src/session.js` | `POST /api/register`, `POST /api/login`, `POST /api/logout`, `GET /api/me`, `DELETE /api/account` |

Supporting endpoints: `GET /api/products/filters` (brand and category lists), `GET /api/vendors`, `GET /api/health`.

Every endpoint except `GET /api/health` and the account endpoints below needs a login. A logged-out request gets `401 { "error": "log in or sign up to <feature>", "loginRequired": true }`, for example `log in or sign up to compare prices across stores`; the `api.js` wrappers throw an error with `err.loginRequired` set, so a page can show the message and send the visitor to log in.

The account endpoints take and return JSON, and the login is a session cookie the browser sends by itself:

| Endpoint | Body | Success | Errors |
|---|---|---|---|
| `POST /api/register` | `{ "username", "password" }` | `201 { "user": { "uid", "username" } }`, logged in | `400` invalid username (3–50 letters, digits, `.`, `-`, `_`) or password (8–72 characters), `409` username taken |
| `POST /api/login` | `{ "username", "password" }` | `200 { "user": { "uid", "username" } }` | `401` wrong username or password |
| `POST /api/logout` | — | `204` | — |
| `GET /api/me` | — | `200 { "user": { "uid", "username" } }`, or `{ "user": null }` when logged out | — |
| `DELETE /api/account` | `{ "password" }` | `204`, logged out; the basket and its items are deleted too | `400` no password, `401` not logged in or wrong password |

Usernames are case-insensitive (`Alice` and `alice` are the same account). `frontend/src/api.js` has a wrapper for each endpoint.

E/R Diagram:

![E/R diagram](ER.png)