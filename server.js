const express = require('express');
const crypto = require('crypto');
const cors = require('cors');
const path = require('path');
const session = require('express-session');
const bcrypt = require('bcrypt');
const config = require('./config');
const defaultDb = require('./database/db');

function log(level, message, meta = {}) {
    console[level === 'error' ? 'error' : 'log'](JSON.stringify({
        ts: new Date().toISOString(),
        level,
        message,
        ...meta
    }));
}

function requireAuth(req, res, next) {
    if (!req.session || !req.session.customer_id) {
        return res.status(401).json({ success: false, message: 'Please login first' });
    }
    return next();
}

function requireAdmin(req, res, next) {
    if (!req.session || !req.session.customer_id) {
        return res.status(401).json({ success: false, message: 'Please login first' });
    }
    if (req.session.role !== 'admin') {
        return res.status(403).json({ success: false, message: 'Admin access required' });
    }
    return next();
}

function toPositiveInt(value) {
    const num = Number(value);
    return Number.isInteger(num) && num > 0 ? num : null;
}

const VALID_PAYMENT_METHODS = new Set(['cod', 'upi', 'card']);

function resolvePayment(rawMethod) {
    const method = typeof rawMethod === 'string' && rawMethod.trim()
        ? rawMethod.trim().toLowerCase()
        : 'cod';
    if (!VALID_PAYMENT_METHODS.has(method)) {
        return null;
    }
    if (method === 'cod') {
        return { paymentMethod: 'cod', paymentStatus: 'pending', paymentRef: null };
    }
    const paymentRef = `PAY-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    return { paymentMethod: method, paymentStatus: 'paid', paymentRef };
}

/**
 * Creates the Express application with an injectable MySQL promise pool.
 */
function createApp(db = defaultDb) {
    const app = express();
    app.set('trust proxy', 1);

    app.use((req, res, next) => {
        req.id = crypto.randomUUID();
        next();
    });

    app.use(cors({
        origin(origin, callback) {
            if (!origin || config.corsOrigins.includes(origin)) {
                return callback(null, true);
            }
            return callback(new Error('Not allowed by CORS'));
        },
        credentials: true
    }));

    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));

    app.use(session({
        secret: config.sessionSecret,
        resave: false,
        saveUninitialized: false,
        cookie: {
            httpOnly: true,
            sameSite: 'lax',
            secure: config.nodeEnv === 'production',
            maxAge: 24 * 60 * 60 * 1000
        }
    }));

    app.use(express.static(path.join(__dirname, 'public')));

    app.get('/', (req, res) => {
        res.sendFile(path.join(__dirname, 'public', 'index.html'));
    });

    app.get('/health', async (req, res) => {
        try {
            await db.query('SELECT 1');
            return res.json({ status: 'ok' });
        } catch (err) {
            console.error('GET /health error:', err.message);
            return res.status(503).json({ status: 'error' });
        }
    });

    app.get('/products', async (req, res) => {
        try {
            const [rows] = await db.query('SELECT * FROM products');
            return res.json(rows);
        } catch (err) {
            console.error('GET /products error:', err.message);
            return res.status(500).json({ success: false, message: 'Failed to load products' });
        }
    });

    app.post('/register', async (req, res) => {
        const full_name = typeof req.body.full_name === 'string' ? req.body.full_name.trim() : '';
        const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
        const password = typeof req.body.password === 'string' ? req.body.password : '';

        if (!full_name || !email || !password) {
            return res.status(400).json({ success: false, message: 'All fields required' });
        }
        if (password.length < 6) {
            return res.status(400).json({ success: false, message: 'Password must be at least 6 characters' });
        }

        try {
            const [existing] = await db.query('SELECT customer_id FROM customers WHERE email = ?', [email]);
            if (existing.length > 0) {
                return res.status(409).json({ success: false, message: 'Email already exists' });
            }

            const hashedPassword = await bcrypt.hash(password, 10);
            await db.query(
                'INSERT INTO customers (full_name, email, password) VALUES (?, ?, ?)',
                [full_name, email, hashedPassword]
            );
            return res.status(201).json({ success: true, message: 'Registration successful' });
        } catch (err) {
            console.error('POST /register error:', err.message);
            return res.status(500).json({ success: false, message: 'Registration failed' });
        }
    });

    app.post('/login', async (req, res) => {
        const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
        const password = typeof req.body.password === 'string' ? req.body.password : '';

        if (!email || !password) {
            return res.status(400).json({ success: false, message: 'Email and password are required' });
        }

        try {
            const [rows] = await db.query('SELECT * FROM customers WHERE email = ?', [email]);
            if (rows.length === 0) {
                return res.status(401).json({ success: false, message: 'Invalid email or password' });
            }

            const customer = rows[0];
            const match = await bcrypt.compare(password, customer.password);
            if (!match) {
                return res.status(401).json({ success: false, message: 'Invalid email or password' });
            }

            const isAdmin = customer.role === 'admin' || (config.adminEmail && customer.email === config.adminEmail);
            req.session.customer_id = customer.customer_id;
            req.session.customer_name = customer.full_name;
            req.session.role = isAdmin ? 'admin' : 'customer';
            return req.session.save((saveErr) => {
                if (saveErr) {
                    console.error('Session save error:', saveErr.message);
                    return res.status(500).json({ success: false, message: 'Login failed' });
                }
                return res.json({
                    success: true,
                    message: 'Login successful',
                    customer_name: customer.full_name,
                    role: req.session.role
                });
            });
        } catch (err) {
            console.error('POST /login error:', err.message);
            return res.status(500).json({ success: false, message: 'Login failed' });
        }
    });

    app.post('/logout', (req, res) => {
        req.session.destroy((err) => {
            if (err) {
                return res.status(500).json({ success: false, message: 'Logout failed' });
            }
            res.clearCookie('connect.sid');
            return res.json({ success: true, message: 'Logged out' });
        });
    });

    app.get('/session', (req, res) => {
        if (req.session && req.session.customer_id) {
            return res.json({
                loggedIn: true,
                customer_name: req.session.customer_name,
                role: req.session.role || 'customer'
            });
        }
        return res.json({ loggedIn: false });
    });

    app.post('/cart/add', requireAuth, async (req, res) => {
        const customerId = req.session.customer_id;
        const productId = toPositiveInt(req.body.product_id);
        const qty = req.body.quantity === undefined ? 1 : toPositiveInt(req.body.quantity);

        if (!productId || !qty) {
            return res.status(400).json({ success: false, message: 'Valid product_id and quantity are required' });
        }

        try {
            const [products] = await db.query(
                'SELECT stock FROM products WHERE product_id = ?',
                [productId]
            );
            if (products.length === 0) {
                return res.status(404).json({ success: false, message: 'Product not found' });
            }

            const [existing] = await db.query(
                'SELECT cart_id, quantity FROM cart WHERE customer_id = ? AND product_id = ?',
                [customerId, productId]
            );

            const currentQty = existing.length > 0 ? Number(existing[0].quantity) : 0;
            if (Number(products[0].stock) < currentQty + qty) {
                return res.status(400).json({ success: false, message: 'Not enough stock available' });
            }

            if (existing.length > 0) {
                await db.query(
                    'UPDATE cart SET quantity = quantity + ? WHERE customer_id = ? AND product_id = ?',
                    [qty, customerId, productId]
                );
            } else {
                await db.query(
                    'INSERT INTO cart (customer_id, product_id, quantity) VALUES (?, ?, ?)',
                    [customerId, productId, qty]
                );
            }

            return res.json({ success: true, message: 'Added to cart' });
        } catch (err) {
            console.error('POST /cart/add error:', err.message);
            return res.status(500).json({ success: false, message: 'Failed to add to cart' });
        }
    });

    app.post('/buy-now', requireAuth, async (req, res) => {
        const customerId = req.session.customer_id;
        const productId = toPositiveInt(req.body.product_id);
        const qty = req.body.quantity === undefined ? 1 : toPositiveInt(req.body.quantity);
        const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
        const phone = typeof req.body.phone === 'string' ? req.body.phone.trim() : '';
        const address = typeof req.body.address === 'string' ? req.body.address.trim() : '';
        const payment = resolvePayment(req.body.payment_method);

        if (!productId || !qty || !name || !phone || !address) {
            return res.status(400).json({ success: false, message: 'Product, quantity, name, phone, and address are required' });
        }
        if (!payment) {
            return res.status(400).json({ success: false, message: 'Invalid payment method' });
        }

        const conn = await db.getConnection();
        try {
            await conn.beginTransaction();

            const [products] = await conn.query(
                'SELECT price FROM products WHERE product_id = ?',
                [productId]
            );
            if (products.length === 0) {
                await conn.rollback();
                return res.status(404).json({ success: false, message: 'Product not found' });
            }

            const totalAmount = Number(products[0].price) * qty;
            const [orderResult] = await conn.query(
                `INSERT INTO orders (customer_id, name, phone, address, total_amount, payment_method, payment_status, payment_ref)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                [customerId, name, phone, address, totalAmount, payment.paymentMethod, payment.paymentStatus, payment.paymentRef]
            );

            await conn.query(
                'INSERT INTO order_items (order_id, product_id, quantity) VALUES (?, ?, ?)',
                [orderResult.insertId, productId, qty]
            );

            await conn.commit();
            return res.json({
                success: true,
                message: 'Buy now order placed',
                order_id: orderResult.insertId,
                payment_method: payment.paymentMethod,
                payment_status: payment.paymentStatus,
                payment_ref: payment.paymentRef
            });
        } catch (err) {
            await conn.rollback();
            console.error('POST /buy-now error:', err.message);
            if (err.sqlState === '45000') {
                return res.status(400).json({ success: false, message: err.sqlMessage || 'Insufficient stock' });
            }
            return res.status(500).json({ success: false, message: 'Order failed' });
        } finally {
            conn.release();
        }
    });

    app.get('/cart', requireAuth, async (req, res) => {
        try {
            const [rows] = await db.query(
                `SELECT 
                    c.cart_id,
                    c.product_id,
                    p.product_name,
                    p.price,
                    p.image_url,
                    c.quantity
                FROM cart c
                JOIN products p ON c.product_id = p.product_id
                WHERE c.customer_id = ?`,
                [req.session.customer_id]
            );
            return res.json(rows);
        } catch (err) {
            console.error('GET /cart error:', err.message);
            return res.status(500).json({ success: false, message: 'Error fetching cart' });
        }
    });

    app.get('/cart/count', async (req, res) => {
        if (!req.session || !req.session.customer_id) {
            return res.json({ count: 0 });
        }

        try {
            const [rows] = await db.query(
                'SELECT SUM(quantity) AS count FROM cart WHERE customer_id = ?',
                [req.session.customer_id]
            );
            return res.json({ count: Number(rows[0].count) || 0 });
        } catch (err) {
            console.error('GET /cart/count error:', err.message);
            return res.status(500).json({ count: 0 });
        }
    });

    app.post('/cart/update', requireAuth, async (req, res) => {
        const customerId = req.session.customer_id;
        const productId = toPositiveInt(req.body.product_id);
        const { action } = req.body;

        if (!productId) {
            return res.status(400).json({ success: false, message: 'Valid product_id is required' });
        }

        let sql;
        if (action === 'increase') {
            sql = 'UPDATE cart SET quantity = quantity + 1 WHERE customer_id = ? AND product_id = ?';
        } else if (action === 'decrease') {
            sql = 'UPDATE cart SET quantity = GREATEST(quantity - 1, 0) WHERE customer_id = ? AND product_id = ?';
        } else {
            return res.status(400).json({ success: false, message: 'Invalid action' });
        }

        try {
            if (action === 'increase') {
                const [products] = await db.query('SELECT stock FROM products WHERE product_id = ?', [productId]);
                const [existing] = await db.query(
                    'SELECT quantity FROM cart WHERE customer_id = ? AND product_id = ?',
                    [customerId, productId]
                );
                const currentQty = existing.length > 0 ? Number(existing[0].quantity) : 0;
                if (products.length === 0 || Number(products[0].stock) < currentQty + 1) {
                    return res.status(400).json({ success: false, message: 'Not enough stock available' });
                }
            }
            await db.query(sql, [customerId, productId]);
            await db.query('DELETE FROM cart WHERE customer_id = ? AND quantity <= 0', [customerId]);
            return res.json({ success: true, message: 'Cart updated' });
        } catch (err) {
            console.error('POST /cart/update error:', err.message);
            return res.status(500).json({ success: false, message: 'Update failed' });
        }
    });

    app.post('/order/place', requireAuth, async (req, res) => {
        const customerId = req.session.customer_id;
        const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
        const phone = typeof req.body.phone === 'string' ? req.body.phone.trim() : '';
        const address = typeof req.body.address === 'string' ? req.body.address.trim() : '';
        const payment = resolvePayment(req.body.payment_method);

        if (!name || !phone || !address) {
            return res.status(400).json({ success: false, message: 'Name, phone, and address are required' });
        }
        if (!payment) {
            return res.status(400).json({ success: false, message: 'Invalid payment method' });
        }

        const conn = await db.getConnection();
        try {
            await conn.beginTransaction();

            const [cartItems] = await conn.query(
                `SELECT c.product_id, c.quantity, p.price
                 FROM cart c
                 JOIN products p ON c.product_id = p.product_id
                 WHERE c.customer_id = ?`,
                [customerId]
            );

            if (cartItems.length === 0) {
                await conn.rollback();
                return res.status(400).json({ success: false, message: 'Your cart is empty' });
            }

            const totalAmount = cartItems.reduce(
                (sum, item) => sum + Number(item.price) * Number(item.quantity),
                0
            );

            const [orderResult] = await conn.query(
                `INSERT INTO orders (customer_id, name, phone, address, total_amount, payment_method, payment_status, payment_ref)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                [customerId, name, phone, address, totalAmount, payment.paymentMethod, payment.paymentStatus, payment.paymentRef]
            );

            const orderItemsValues = cartItems.map((item) => [
                orderResult.insertId,
                item.product_id,
                item.quantity
            ]);
            await conn.query(
                'INSERT INTO order_items (order_id, product_id, quantity) VALUES ?',
                [orderItemsValues]
            );

            await conn.query('DELETE FROM cart WHERE customer_id = ?', [customerId]);
            await conn.commit();
            return res.json({
                success: true,
                message: 'Order placed successfully',
                order_id: orderResult.insertId,
                payment_method: payment.paymentMethod,
                payment_status: payment.paymentStatus,
                payment_ref: payment.paymentRef
            });
        } catch (err) {
            await conn.rollback();
            log('error', 'POST /order/place failed', { reqId: req.id, error: err.message });
            if (err.sqlState === '45000') {
                return res.status(400).json({ success: false, message: err.sqlMessage || 'Insufficient stock' });
            }
            return res.status(500).json({ success: false, message: 'Order failed' });
        } finally {
            conn.release();
        }
    });

    app.get('/my-orders', requireAuth, async (req, res) => {
        const sql = `
            SELECT
                o.order_id,
                o.name,
                o.phone,
                o.address,
                o.status,
                o.payment_method,
                o.payment_status,
                o.payment_ref,
                o.created_at,
                o.total_amount,
                oi.product_id,
                oi.quantity,
                p.product_name,
                p.price,
                p.image_url
            FROM orders o
            JOIN order_items oi ON o.order_id = oi.order_id
            JOIN products p ON oi.product_id = p.product_id
            WHERE o.customer_id = ?
            ORDER BY o.order_id DESC
        `;

        try {
            const [rows] = await db.query(sql, [req.session.customer_id]);
            const orders = {};

            for (const row of rows) {
                if (!orders[row.order_id]) {
                    orders[row.order_id] = {
                        order_id: row.order_id,
                        name: row.name,
                        phone: row.phone,
                        address: row.address,
                        status: row.status,
                        payment_method: row.payment_method,
                        payment_status: row.payment_status,
                        payment_ref: row.payment_ref,
                        created_at: row.created_at,
                        total_amount: row.total_amount,
                        items: []
                    };
                }
                orders[row.order_id].items.push({
                    product_id: row.product_id,
                    product_name: row.product_name,
                    price: row.price,
                    quantity: row.quantity,
                    image_url: row.image_url
                });
            }

            return res.json(Object.values(orders));
        } catch (err) {
            log('error', 'GET /my-orders failed', { reqId: req.id, error: err.message });
            return res.status(500).json({ success: false, message: 'Error fetching orders' });
        }
    });

    app.post('/orders/:id/cancel', requireAuth, async (req, res) => {
        const customerId = req.session.customer_id;
        const orderId = toPositiveInt(req.params.id);
        if (!orderId) {
            return res.status(400).json({ success: false, message: 'Invalid order id' });
        }

        const conn = await db.getConnection();
        try {
            await conn.beginTransaction();

            const [orders] = await conn.query(
                'SELECT order_id, status FROM orders WHERE order_id = ? AND customer_id = ?',
                [orderId, customerId]
            );
            if (orders.length === 0) {
                await conn.rollback();
                return res.status(404).json({ success: false, message: 'Order not found' });
            }
            if (orders[0].status !== 'placed') {
                await conn.rollback();
                return res.status(400).json({ success: false, message: `Cannot cancel an order with status "${orders[0].status}"` });
            }

            const [items] = await conn.query(
                'SELECT product_id, quantity FROM order_items WHERE order_id = ?',
                [orderId]
            );

            for (const item of items) {
                await conn.query(
                    'UPDATE products SET stock = stock + ? WHERE product_id = ?',
                    [item.quantity, item.product_id]
                );
            }

            await conn.query(
                'UPDATE orders SET status = ? WHERE order_id = ? AND customer_id = ?',
                ['cancelled', orderId, customerId]
            );

            await conn.commit();
            return res.json({ success: true, message: 'Order cancelled', order_id: orderId, status: 'cancelled' });
        } catch (err) {
            await conn.rollback();
            log('error', 'POST /orders/:id/cancel failed', { reqId: req.id, error: err.message });
            return res.status(500).json({ success: false, message: 'Failed to cancel order' });
        } finally {
            conn.release();
        }
    });

    app.get('/admin/overview', requireAdmin, async (req, res) => {
        try {
            const [products] = await db.query('SELECT * FROM products ORDER BY product_id ASC');
            const [orderRows] = await db.query(
                `SELECT o.order_id, o.customer_id, o.name, o.phone, o.address, o.status,
                        o.payment_method, o.payment_status, o.payment_ref, o.created_at, o.total_amount,
                        c.email AS customer_email,
                        oi.product_id, oi.quantity, p.product_name, p.price
                 FROM orders o
                 LEFT JOIN customers c ON o.customer_id = c.customer_id
                 LEFT JOIN order_items oi ON o.order_id = oi.order_id
                 LEFT JOIN products p ON oi.product_id = p.product_id
                 ORDER BY o.order_id DESC`
            );

            const ordersMap = {};
            for (const row of orderRows) {
                if (!ordersMap[row.order_id]) {
                    ordersMap[row.order_id] = {
                        order_id: row.order_id,
                        customer_name: row.name,
                        customer_email: row.customer_email || '',
                        phone: row.phone,
                        address: row.address,
                        status: row.status,
                        payment_method: row.payment_method,
                        payment_status: row.payment_status,
                        payment_ref: row.payment_ref,
                        created_at: row.created_at,
                        total_amount: Number(row.total_amount) || 0,
                        items: []
                    };
                }
                if (row.product_id) {
                    ordersMap[row.order_id].items.push({
                        product_id: row.product_id,
                        product_name: row.product_name,
                        quantity: row.quantity,
                        price: Number(row.price) || 0
                    });
                }
            }

            const orders = Object.values(ordersMap);
            const activeOrders = orders.filter((o) => o.status !== 'cancelled');
            const totalRevenue = activeOrders.reduce((sum, o) => sum + o.total_amount, 0);
            const pendingCodCount = activeOrders.filter(
                (o) => o.payment_method === 'cod' && o.payment_status === 'pending'
            ).length;
            const lowStockCount = products.filter((p) => Number(p.stock) <= 5).length;

            return res.json({
                metrics: {
                    totalOrders: orders.length,
                    totalRevenue,
                    pendingCodCount,
                    lowStockCount
                },
                orders,
                products
            });
        } catch (err) {
            log('error', 'GET /admin/overview failed', { reqId: req.id, error: err.message });
            return res.status(500).json({ success: false, message: 'Failed to load store overview' });
        }
    });

    app.post('/admin/orders/:id/status', requireAdmin, async (req, res) => {
        const orderId = toPositiveInt(req.params.id);
        const status = typeof req.body.status === 'string' ? req.body.status.trim().toLowerCase() : '';
        const allowedStatuses = new Set(['placed', 'packed', 'shipped', 'delivered', 'cancelled']);

        if (!orderId || !allowedStatuses.has(status)) {
            return res.status(400).json({ success: false, message: 'Valid order_id and status are required' });
        }

        const conn = await db.getConnection();
        try {
            await conn.beginTransaction();

            const [orders] = await conn.query(
                'SELECT order_id, status, payment_method, payment_status FROM orders WHERE order_id = ?',
                [orderId]
            );
            if (orders.length === 0) {
                await conn.rollback();
                return res.status(404).json({ success: false, message: 'Order not found' });
            }

            const current = orders[0];
            if (status === 'cancelled' && current.status !== 'cancelled') {
                const [items] = await conn.query('SELECT product_id, quantity FROM order_items WHERE order_id = ?', [orderId]);
                for (const item of items) {
                    await conn.query('UPDATE products SET stock = stock + ? WHERE product_id = ?', [item.quantity, item.product_id]);
                }
            }

            const nextPaymentStatus = status === 'delivered' && current.payment_method === 'cod'
                ? 'paid'
                : current.payment_status;

            await conn.query(
                'UPDATE orders SET status = ?, payment_status = ? WHERE order_id = ?',
                [status, nextPaymentStatus, orderId]
            );

            await conn.commit();
            return res.json({ success: true, message: 'Order status updated', order_id: orderId, status, payment_status: nextPaymentStatus });
        } catch (err) {
            await conn.rollback();
            log('error', 'POST /admin/orders/:id/status failed', { reqId: req.id, error: err.message });
            return res.status(500).json({ success: false, message: 'Failed to update order status' });
        } finally {
            conn.release();
        }
    });

    app.post('/admin/products', requireAdmin, async (req, res) => {
        const product_name = typeof req.body.product_name === 'string' ? req.body.product_name.trim() : '';
        const description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
        const image_url = typeof req.body.image_url === 'string' ? req.body.image_url.trim() : '';
        const price = Number(req.body.price);
        const stock = Number(req.body.stock);

        if (!product_name || !Number.isFinite(price) || price <= 0 || !Number.isInteger(stock) || stock < 0) {
            return res.status(400).json({ success: false, message: 'Valid product_name, positive price, and non-negative integer stock are required' });
        }

        try {
            const [result] = await db.query(
                'INSERT INTO products (product_name, description, price, stock, image_url) VALUES (?, ?, ?, ?, ?)',
                [product_name, description, price, stock, image_url || '/images/image1.jpg']
            );
            return res.status(201).json({ success: true, message: 'Product added', product_id: result.insertId });
        } catch (err) {
            log('error', 'POST /admin/products failed', { reqId: req.id, error: err.message });
            return res.status(500).json({ success: false, message: 'Failed to add product' });
        }
    });

    app.post('/admin/products/:id', requireAdmin, async (req, res) => {
        const productId = toPositiveInt(req.params.id);
        const price = Number(req.body.price);
        const stock = Number(req.body.stock);

        if (!productId || !Number.isFinite(price) || price <= 0 || !Number.isInteger(stock) || stock < 0) {
            return res.status(400).json({ success: false, message: 'Valid product_id, price, and stock are required' });
        }

        try {
            await db.query('UPDATE products SET price = ?, stock = ? WHERE product_id = ?', [price, stock, productId]);
            return res.json({ success: true, message: 'Product updated' });
        } catch (err) {
            log('error', 'POST /admin/products/:id failed', { reqId: req.id, error: err.message });
            return res.status(500).json({ success: false, message: 'Failed to update product' });
        }
    });

    return app;
}

if (require.main === module) {
    const app = createApp();
    const server = app.listen(config.port, () => {
        log('info', 'Server started', { url: `http://localhost:${config.port}`, env: config.nodeEnv });
    });

    const shutdown = () => {
        server.close(async () => {
            try {
                await defaultDb.end();
            } finally {
                process.exit(0);
            }
        });
    };

    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
}

module.exports = { createApp };
