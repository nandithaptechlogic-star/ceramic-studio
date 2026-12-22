<div align="center">

# Ceramic Studio

**Full-Stack Artisan Pottery E-Commerce Platform**

[![Node.js](https://img.shields.io/badge/Node.js-22.x-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-5.x-000000?logo=express&logoColor=white)](https://expressjs.com/)
[![MariaDB / MySQL](https://img.shields.io/badge/MariaDB%20%2F%20MySQL-InnoDB-003545?logo=mariadb&logoColor=white)](https://mariadb.org/)
[![Docker](https://img.shields.io/badge/Docker-Ready-2496ED?logo=docker&logoColor=white)](https://www.docker.com/)

An end-to-end e-commerce web application for browsing handcrafted ceramics, managing persistent shopping carts, placing atomic orders with trigger-enforced inventory control, and tracking order history.

</div>

---

## Team Members (Batch 43 — BMSIT&M)

| Name | USN |
| :--- | :--- |
| **Nanditha P** | `1TD24CS172` |
| **Suma Lamani** | `1TD24CS296` |
| **Aishwarya** | `1BY25CS403` |
| **Radhika** | `1BY24CS223` |

---

## System Architecture

```mermaid
flowchart LR
    Browser["Browser Client (8 HTML Pages + public/app.js)"] -->|"HTTPS / Session Cookie (httpOnly, sameSite=lax)"| Express["Express 5 API (server.js)"]
    Browser -->|"Reverse Geocoding (Geolocation)"| Nominatim["OpenStreetMap Nominatim API"]
    Express -->|"mysql2/promise Pool"| DB[("MariaDB / MySQL")]
    DB -->|"BEFORE INSERT ON order_items"| StockCheck["Trigger: check_stock_before_order"]
    DB -->|"AFTER INSERT ON order_items"| StockReduce["Trigger: reduce_stock_after_order -> stock_log"]
    DB -->|"AFTER INSERT ON orders"| OrderAudit["Trigger: after_order_insert -> order_log"]
```

---

## Key Capabilities

- **Session-Based Authentication:** Registration and login backed by `bcrypt` password hashing and `express-session` cookies (`httpOnly`, `sameSite: 'lax'`, `secure` in production behind reverse proxies).
- **Unified Multi-Page Storefront:** Shared header, navigation, authentication state, and live cart counter injected across all 8 pages via `public/app.js`.
- **Persistent Cart & Express Checkout:**
  - Add items, increment/decrement quantities, and auto-prune zero-quantity rows.
  - **Cart Checkout (`POST /order/place`)** and **Express Buy Now (`POST /buy-now`)** both execute inside MySQL transactions (`BEGIN` / `COMMIT` / `ROLLBACK`), with `Buy Now` preserving existing cart items.
- **Database-Level Inventory & Audit Integrity:**
  - `check_stock_before_order` rejects orders exceeding available stock (`SQLSTATE '45000'`).
  - `reduce_stock_after_order` decrements `products.stock` and records stock deltas in `stock_log`.
  - `after_order_insert` records order creation events in `order_log`.
- **Location-Assisted Delivery:** Optional browser Geolocation + OpenStreetMap Nominatim reverse geocoding on checkout, with manual address entry fallback.
- **Security & Validation:** Origin-allowlisted CORS (`CORS_ORIGINS`), HTML escaping (`escapeHtml`) against DOM XSS, `POST /logout` against CSRF, and parameterized SQL queries throughout.

---

## Project Structure

```text
ceramic-studio/
├── config.js               # Environment loader & validated runtime config
├── server.js               # Express 5 app, auth/cart/order routes, healthcheck, graceful shutdown
├── database/
│   ├── db.js               # mysql2/promise connection pool
│   └── schema.sql          # Idempotent schema, triggers, and sample catalog seed
├── public/
│   ├── app.js              # Shared header/session sync, XSS escaping, image resolver, toasts
│   ├── style.css           # Unified responsive stylesheet
│   ├── index.html          # Storefront catalog & Buy Now modal
│   ├── login.html          # Customer sign-in + optional geolocation capture
│   ├── register.html       # Customer registration
│   ├── cart.html           # Persistent cart management
│   ├── address.html        # Delivery details & payment selection
│   ├── order-success.html  # Order confirmation screen
│   └── orders.html         # Customer order history & spend summary
├── tests/
│   └── server.test.js      # Automated API integration tests (node --test)
├── Dockerfile              # Production Node 22 Alpine container with /health check
├── .env.example            # Environment variable template
└── package.json
```

---

## API Reference

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | Verifies database connectivity (`SELECT 1`) |
| `GET` | `/products` | Public | Returns all ceramic products and stock levels |
| `POST` | `/register` | Public | Validates input, hashes password (`bcrypt`), creates customer |
| `POST` | `/login` | Public | Verifies credentials and initializes session cookie |
| `POST` | `/logout` | Session | Destroys session and clears `connect.sid` cookie |
| `GET` | `/session` | Public | Returns `{ loggedIn, customer_name }` |
| `GET` | `/cart` | Required | Returns authenticated customer's cart joined with `products` |
| `GET` | `/cart/count` | Public | Returns total item quantity in active cart |
| `POST` | `/cart/add` | Required | Adds or increments a product in the cart |
| `POST` | `/cart/update` | Required | Increments/decrements item quantity and prunes `<= 0` rows |
| `POST` | `/order/place` | Required | Transactional checkout of all cart items, then clears cart |
| `POST` | `/buy-now` | Required | Transactional single-item checkout without modifying cart |
| `GET` | `/my-orders` | Required | Returns customer orders grouped by `order_id` with line items |

---

## Database Schema

```mermaid
erDiagram
    customers ||--o{ cart : has
    products ||--o{ cart : contains
    customers ||--o{ orders : places
    orders ||--o{ order_items : includes
    products ||--o{ order_items : references
```

- **Transactional Tables:** `customers`, `products`, `cart`, `orders`, `order_items`
- **Audit Tables:** `stock_log`, `order_log`

---

## Quickstart (Local Development)

1. **Clone & install dependencies**
   ```bash
   git clone https://github.com/nandithaptechlogic-star/ceramic-studio.git
   cd ceramic-studio
   npm install
   ```

2. **Configure environment variables**
   ```bash
   cp .env.example .env
   ```
   Update `DB_PASSWORD` and `SESSION_SECRET` in `.env`.

3. **Initialize the database**
   ```bash
   mysql -u root -p < database/schema.sql
   ```

4. **Run tests**
   ```bash
   npm test
   ```

5. **Start the server**
   ```bash
   npm start
   ```
   Open [http://localhost:3000](http://localhost:3000).

---

## Deployment

### Vercel (Serverless + Cloud MySQL/MariaDB)
1. Provision a managed MySQL/MariaDB database (e.g., Aiven, TiDB Cloud, or Railway) and run `database/schema.sql`.
2. Import the repository into Vercel (`api/index.js` and `vercel.json` are preconfigured, and sessions are persisted in MySQL via `database/sessionStore.js`).
3. Set these Environment Variables in Vercel:
   - `NODE_ENV=production`
   - `SESSION_SECRET=<long-random-secret>`
   - `ADMIN_EMAIL=<owner-email>`
   - `CORS_ORIGINS=https://your-app.vercel.app`
   - `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, `DB_SSL=true`

### Docker
```bash
docker build -t ceramicstudio .
docker run -d -p 3000:3000 --env-file .env ceramicstudio
```

### PaaS (Render / Railway / Fly.io)
Configure the following environment variables:
- `NODE_ENV=production`
- `PORT=3000` (or platform-assigned port)
- `SESSION_SECRET=<long-random-secret>`
- `CORS_ORIGINS=https://your-domain.com`
- `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`

Health check endpoint: `GET /health`
