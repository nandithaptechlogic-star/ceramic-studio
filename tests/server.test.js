const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const { createApp } = require('../server');

function createMockDb() {
    const state = {
        customers: [],
        products: [
            { product_id: 1, product_name: 'Aura Bloom Vase', price: 750, stock: 5, image_url: '/images/image1.jpg' }
        ],
        cart: [],
        orders: [],
        orderItems: []
    };

    async function runQuery(sql, params = []) {
        if (sql === 'SELECT 1') {
            return [[{ 1: 1 }]];
        }
        if (sql.startsWith('SELECT * FROM products')) {
            return [state.products];
        }
        if (sql.startsWith('SELECT customer_id FROM customers WHERE email = ?')) {
            return [state.customers.filter((c) => c.email === params[0])];
        }
        if (sql.startsWith('INSERT INTO customers')) {
            const customer = {
                customer_id: state.customers.length + 1,
                full_name: params[0],
                email: params[1],
                password: params[2]
            };
            state.customers.push(customer);
            return [{ insertId: customer.customer_id }];
        }
        if (sql.startsWith('SELECT * FROM customers WHERE email = ?')) {
            return [state.customers.filter((c) => c.email === params[0])];
        }
        if (sql.startsWith('SELECT stock FROM products WHERE product_id = ?')) {
            return [state.products.filter((p) => p.product_id === params[0])];
        }
        if (sql.startsWith('SELECT cart_id, quantity FROM cart') || sql.startsWith('SELECT quantity FROM cart')) {
            return [state.cart.filter((i) => i.customer_id === params[0] && i.product_id === params[1])];
        }
        if (sql.startsWith('INSERT INTO cart')) {
            state.cart.push({
                cart_id: state.cart.length + 1,
                customer_id: params[0],
                product_id: params[1],
                quantity: params[2]
            });
            return [{ insertId: state.cart.length }];
        }
        if (sql.startsWith('UPDATE cart SET quantity = quantity + 1')) {
            const item = state.cart.find((i) => i.customer_id === params[0] && i.product_id === params[1]);
            if (item) item.quantity += 1;
            return [{}];
        }
        if (sql.startsWith('UPDATE cart SET quantity = GREATEST(quantity - 1, 0)')) {
            const item = state.cart.find((i) => i.customer_id === params[0] && i.product_id === params[1]);
            if (item) item.quantity = Math.max(item.quantity - 1, 0);
            return [{}];
        }
        if (sql.includes('FROM cart c') && sql.includes('JOIN products p')) {
            const rows = state.cart
                .filter((c) => c.customer_id === params[0])
                .map((c) => {
                    const p = state.products.find((prod) => prod.product_id === c.product_id);
                    return { product_id: c.product_id, quantity: c.quantity, price: p ? p.price : 0 };
                });
            return [rows];
        }
        if (sql.startsWith('DELETE FROM cart WHERE customer_id = ? AND quantity <= 0')) {
            state.cart = state.cart.filter((i) => !(i.customer_id === params[0] && i.quantity <= 0));
            return [{}];
        }
        if (sql === 'DELETE FROM cart WHERE customer_id = ?') {
            state.cart = state.cart.filter((i) => i.customer_id !== params[0]);
            return [{}];
        }
        if (sql.startsWith('SELECT SUM(quantity) AS count FROM cart')) {
            const count = state.cart
                .filter((i) => i.customer_id === params[0])
                .reduce((sum, i) => sum + i.quantity, 0);
            return [[{ count }]];
        }
        if (sql.startsWith('SELECT price FROM products WHERE product_id = ?')) {
            return [state.products.filter((p) => p.product_id === params[0])];
        }
        if (sql.startsWith('INSERT INTO orders')) {
            const orderId = state.orders.length + 1;
            state.orders.push({
                order_id: orderId,
                customer_id: params[0],
                name: params[1],
                phone: params[2],
                address: params[3],
                status: 'placed',
                total_amount: params[4],
                payment_method: params[5] || 'cod',
                payment_status: params[6] || 'pending',
                payment_ref: params[7] || null
            });
            return [{ insertId: orderId }];
        }
        if (sql === 'SELECT order_id, status FROM orders WHERE order_id = ? AND customer_id = ?') {
            return [state.orders.filter((o) => o.order_id === params[0] && o.customer_id === params[1])];
        }
        if (sql === 'SELECT product_id, quantity FROM order_items WHERE order_id = ?') {
            return [state.orderItems.filter((oi) => oi.order_id === params[0])];
        }
        if (sql === 'UPDATE products SET stock = stock + ? WHERE product_id = ?') {
            const prod = state.products.find((p) => p.product_id === params[1]);
            if (prod) prod.stock += params[0];
            return [{}];
        }
        if (sql === 'UPDATE orders SET status = ? WHERE order_id = ? AND customer_id = ?') {
            const order = state.orders.find((o) => o.order_id === params[1] && o.customer_id === params[2]);
            if (order) order.status = params[0];
            return [{}];
        }
        if (sql.startsWith('INSERT INTO order_items (order_id, product_id, quantity) VALUES ?')) {
            for (const [orderId, productId, quantity] of params[0]) {
                const prod = state.products.find((p) => p.product_id === productId);
                if (!prod || prod.stock < quantity) {
                    const err = new Error('Not enough stock available');
                    err.sqlState = '45000';
                    err.sqlMessage = 'Not enough stock available';
                    throw err;
                }
                state.orderItems.push({ order_id: orderId, product_id: productId, quantity });
            }
            return [{ insertId: state.orderItems.length }];
        }
        if (sql.startsWith('INSERT INTO order_items')) {
            const [orderId, productId, quantity] = params;
            const prod = state.products.find((p) => p.product_id === productId);
            if (!prod || prod.stock < quantity) {
                const err = new Error('Not enough stock available');
                err.sqlState = '45000';
                err.sqlMessage = 'Not enough stock available';
                throw err;
            }
            state.orderItems.push({ order_id: orderId, product_id: productId, quantity });
            return [{ insertId: state.orderItems.length }];
        }
        if (sql.includes('FROM orders o') && sql.includes('JOIN order_items oi')) {
            const rows = [];
            for (const order of state.orders.filter((o) => o.customer_id === params[0])) {
                for (const item of state.orderItems.filter((oi) => oi.order_id === order.order_id)) {
                    const prod = state.products.find((p) => p.product_id === item.product_id);
                    rows.push({
                        order_id: order.order_id,
                        name: order.name,
                        phone: order.phone,
                        address: order.address,
                        status: 'placed',
                        payment_method: order.payment_method,
                        payment_status: order.payment_status,
                        payment_ref: order.payment_ref,
                        created_at: new Date().toISOString(),
                        total_amount: order.total_amount,
                        product_id: item.product_id,
                        quantity: item.quantity,
                        product_name: prod ? prod.product_name : 'Unknown',
                        price: prod ? prod.price : 0,
                        image_url: prod ? prod.image_url : ''
                    });
                }
            }
            return [rows];
        }
        throw new Error(`Unhandled SQL in mock: ${sql}`);
    }

    return {
        state,
        query: runQuery,
        async getConnection() {
            return {
                query: runQuery,
                async beginTransaction() {},
                async commit() {},
                async rollback() {},
                release() {}
            };
        }
    };
}

describe('CeramicStudio API', () => {
    let server;
    let baseUrl;
    let mockDb;

    before(async () => {
        mockDb = createMockDb();
        const passwordHash = await bcrypt.hash('secret123', 10);
        mockDb.state.customers.push({
            customer_id: 1,
            full_name: 'Test Potter',
            email: 'potter@example.com',
            password: passwordHash
        });

        const app = createApp(mockDb);
        await new Promise((resolve) => {
            server = app.listen(0, '127.0.0.1', () => {
                const { port } = server.address();
                baseUrl = `http://127.0.0.1:${port}`;
                resolve();
            });
        });
    });

    after(async () => {
        await new Promise((resolve) => server.close(resolve));
    });

    it('returns health status ok', async () => {
        const res = await fetch(`${baseUrl}/health`);
        assert.equal(res.status, 200);
        const body = await res.json();
        assert.equal(body.status, 'ok');
    });

    it('validates registration and rejects duplicate emails', async () => {
        const shortPass = await fetch(`${baseUrl}/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ full_name: 'New User', email: 'new@example.com', password: '123' })
        });
        assert.equal(shortPass.status, 400);

        const dupEmail = await fetch(`${baseUrl}/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ full_name: 'Test Potter', email: 'potter@example.com', password: 'password123' })
        });
        assert.equal(dupEmail.status, 409);

        const created = await fetch(`${baseUrl}/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ full_name: 'New Potter', email: 'new@example.com', password: 'password123' })
        });
        assert.equal(created.status, 201);
    });

    it('rejects disallowed CORS origins', async () => {
        const res = await fetch(`${baseUrl}/products`, {
            headers: { Origin: 'https://evil.example.com' }
        });
        assert.equal(res.status, 500);
    });

    it('returns JSON 401 on invalid login instead of plain text', async () => {
        const res = await fetch(`${baseUrl}/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: 'potter@example.com', password: 'wrong' })
        });
        assert.equal(res.status, 401);
        const body = await res.json();
        assert.equal(body.success, false);
    });

    it('logs in, updates cart, and places buy-now order without wiping cart', async () => {
        const loginRes = await fetch(`${baseUrl}/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: 'potter@example.com', password: 'secret123' })
        });
        assert.equal(loginRes.status, 200);
        const cookie = loginRes.headers.get('set-cookie').split(';')[0];

        const addRes = await fetch(`${baseUrl}/cart/add`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: cookie },
            body: JSON.stringify({ product_id: 1, quantity: 1 })
        });
        assert.equal(addRes.status, 200);
        assert.equal(mockDb.state.cart.length, 1);

        const buyNowRes = await fetch(`${baseUrl}/buy-now`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: cookie },
            body: JSON.stringify({
                product_id: 1,
                quantity: 1,
                name: 'Test Potter',
                phone: '9999999999',
                address: '123 Clay St'
            })
        });
        assert.equal(buyNowRes.status, 200);
        assert.equal(mockDb.state.orders.length, 1);
        assert.equal(mockDb.state.cart.length, 1);

        const decRes = await fetch(`${baseUrl}/cart/update`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: cookie },
            body: JSON.stringify({ product_id: 1, action: 'decrease' })
        });
        assert.equal(decRes.status, 200);
        assert.equal(mockDb.state.cart.length, 0);

        const emptyOrderRes = await fetch(`${baseUrl}/order/place`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: cookie },
            body: JSON.stringify({
                name: 'Test Potter',
                phone: '9999999999',
                address: '123 Clay St'
            })
        });
        assert.equal(emptyOrderRes.status, 400);

        await fetch(`${baseUrl}/cart/add`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: cookie },
            body: JSON.stringify({ product_id: 1, quantity: 2 })
        });
        const cartOrderRes = await fetch(`${baseUrl}/order/place`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: cookie },
            body: JSON.stringify({
                name: 'Test Potter',
                phone: '9999999999',
                address: '123 Clay St',
                payment_method: 'upi'
            })
        });
        assert.equal(cartOrderRes.status, 200);
        const cartOrderBody = await cartOrderRes.json();
        assert.equal(cartOrderBody.payment_method, 'upi');
        assert.equal(cartOrderBody.payment_status, 'paid');
        assert.match(cartOrderBody.payment_ref, /^PAY-[A-F0-9]{8}$/);
        assert.equal(mockDb.state.cart.length, 0);
        assert.equal(mockDb.state.orders.length, 2);

        const invalidPayRes = await fetch(`${baseUrl}/buy-now`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: cookie },
            body: JSON.stringify({
                product_id: 1,
                quantity: 1,
                name: 'Test Potter',
                phone: '9999999999',
                address: '123 Clay St',
                payment_method: 'invalid_method'
            })
        });
        assert.equal(invalidPayRes.status, 400);

        const ordersRes = await fetch(`${baseUrl}/my-orders`, {
            headers: { Cookie: cookie }
        });
        assert.equal(ordersRes.status, 200);
        const ordersBody = await ordersRes.json();
        assert.equal(ordersBody.length, 2);

        const overStockRes = await fetch(`${baseUrl}/buy-now`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: cookie },
            body: JSON.stringify({
                product_id: 1,
                quantity: 999,
                name: 'Test Potter',
                phone: '9999999999',
                address: '123 Clay St'
            })
        });
        assert.equal(overStockRes.status, 400);

        const stockBeforeCancel = mockDb.state.products[0].stock;
        const cancelRes = await fetch(`${baseUrl}/orders/2/cancel`, {
            method: 'POST',
            headers: { Cookie: cookie }
        });
        assert.equal(cancelRes.status, 200);
        const cancelBody = await cancelRes.json();
        assert.equal(cancelBody.status, 'cancelled');
        assert.equal(mockDb.state.products[0].stock, stockBeforeCancel + 2);

        const doubleCancelRes = await fetch(`${baseUrl}/orders/2/cancel`, {
            method: 'POST',
            headers: { Cookie: cookie }
        });
        assert.equal(doubleCancelRes.status, 400);
    });
});
