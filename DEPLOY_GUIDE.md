# Triển khai ANIE-HMI với MariaDB 11.4 LTS

Server (`server.js`) lưu toàn bộ dữ liệu CMS, tài khoản, logo và video HLS trong MariaDB 11.4.
Các bảng (`cms_data`, `cms_schemas`, `cms_settings`, `cms_files`, `cms_videos`, `cms_users`, `cms_secrets`)
được tạo tự động ở lần khởi động đầu tiên; database trống sẽ được nạp dữ liệu mẫu từ `seed-data.json`.

## Biến môi trường

| Biến | Bắt buộc | Ý nghĩa |
|---|---|---|
| `DATABASE_URL` | có* | `mysql://user:password@host:3306/anie_cms` (mật khẩu có ký tự đặc biệt thì mã hoá URL) |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | có* | Dùng thay cho `DATABASE_URL` |
| `DB_SSL` | không | `true` để bật TLS khi database ở máy khác qua Internet |
| `DB_POOL_SIZE` | không | Số kết nối tối đa (mặc định 10) |
| `CMS_ADMIN_EMAIL`, `CMS_ADMIN_PASSWORD` | có | Tài khoản admin đầu tiên của `/cms` (mật khẩu ≥ 8 ký tự) |
| `CMS_SECRET` | nên có | Chuỗi ký token đăng nhập (`openssl rand -hex 32`) |
| `PORT` | không | Mặc định 3000 |

\* Đặt `DATABASE_URL` **hoặc** nhóm `DB_*`. Nếu không kết nối được database, server báo `[FATAL]` và dừng.

## Chạy trên máy dev

```bash
docker compose up -d          # MariaDB 11.4 tại 127.0.0.1:3306 (xem docker-compose.yml)
cp .env.example .env          # rồi điền CMS_ADMIN_EMAIL / CMS_ADMIN_PASSWORD
npm install
npm run dev                   # = node --env-file=.env server.js
```

Mở http://localhost:3000 và http://localhost:3000/cms.

## Chạy bằng Docker (app + MariaDB)

Tạo file `.env` cạnh `docker-compose.yml`:

```ini
CMS_ADMIN_EMAIL=admin@example.com
CMS_ADMIN_PASSWORD=mat-khau-it-nhat-8-ky-tu
CMS_SECRET=chuoi-ngau-nhien-dai          # openssl rand -hex 32
MARIADB_PASSWORD=mat-khau-database
MARIADB_ROOT_PASSWORD=mat-khau-root
# APP_PORT=3000                           # đổi nếu cổng 3000 đã bị chiếm
```

```bash
docker compose up -d --build     # build image anie-hmi và chạy cùng MariaDB 11.4
docker compose ps                # cả hai phải ở trạng thái healthy
docker compose logs -f app       # xem log server
docker compose down              # dừng (dữ liệu giữ trong volume mariadb_data)
docker compose down -v           # dừng và XOÁ toàn bộ dữ liệu
```

Trang web: http://localhost:3000 (hoặc cổng `APP_PORT`) và `/cms`. Dữ liệu nằm trong Docker volume `mariadb_data`.
App chỉ lắng nghe trên `127.0.0.1` của máy chạy Docker (không mở cổng ra Internet). Trên VPS, cho Nginx proxy tới `http://127.0.0.1:3000` để truy cập qua tên miền.
Không đổi `MARIADB_PASSWORD` sau lần chạy đầu: MariaDB chỉ đặt mật khẩu khi khởi tạo volume.

## Cài MariaDB 11.4 trên VPS (Ubuntu 22.04/24.04)

```bash
curl -LsS https://r.mariadb.com/downloads/mariadb_repo_setup | sudo bash -s -- --mariadb-server-version="mariadb-11.4"
sudo apt update && sudo apt install -y mariadb-server
sudo mariadb-secure-installation
```

Cho phép lưu video/JSON lớn — thêm vào `/etc/mysql/mariadb.conf.d/99-anie.cnf`:

```ini
[mysqld]
max_allowed_packet = 64M
character-set-server = utf8mb4
collation-server = utf8mb4_unicode_ci
```

```bash
sudo systemctl restart mariadb
sudo mariadb <<'SQL'
CREATE DATABASE anie_cms CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'anie'@'localhost' IDENTIFIED BY 'MAT_KHAU_MANH';
GRANT ALL PRIVILEGES ON anie_cms.* TO 'anie'@'localhost';
FLUSH PRIVILEGES;
SQL
```

Khi server Node chạy cùng VPS: `DATABASE_URL=mysql://anie:MAT_KHAU_MANH@127.0.0.1:3306/anie_cms`.

Nếu server Node chạy nơi khác (vd Render) thì phải mở MariaDB ra Internet: tạo user `'anie'@'%'`,
đặt `bind-address = 0.0.0.0`, chỉ mở cổng 3306 cho IP cần thiết, bật TLS cho MariaDB và đặt `DB_SSL=true`.
Render không có dịch vụ MariaDB nên luôn cần một máy chủ MariaDB riêng.

## Chuyển dữ liệu cũ (Turso / SQLite) sang MariaDB

Làm một lần, trên máy có đủ devDependencies (`npm install`, không dùng `--omit=dev`):

1. Trỏ server vào MariaDB mới và chạy một lần để tạo bảng (`npm start`), rồi dừng server.
2. Chép dữ liệu (script **xoá** dữ liệu đang có trong các bảng `cms_*` đích rồi chép từ nguồn, trong một transaction):

```bash
# Từ Turso
DATABASE_URL=mysql://... SOURCE_TURSO_URL=libsql://... SOURCE_TURSO_TOKEN=... npm run migrate:mariadb -- --yes
# Hoặc từ file SQLite local
DATABASE_URL=mysql://... SOURCE_SQLITE_FILE=./data/anie_cms.db npm run migrate:mariadb -- --yes
```

3. Khởi động lại server. Tài khoản thành viên, mật khẩu, dữ liệu CMS, logo và video được giữ nguyên.
   Nếu `CMS_SECRET` giống trước thì thành viên không phải đăng nhập lại.

## Sao lưu

```bash
mariadb-dump --single-transaction --max-allowed-packet=64M anie_cms | gzip > anie_cms_$(date +%F).sql.gz
```
