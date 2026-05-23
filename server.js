const express = require('express');
const cors = require('cors');
const path = require('path');
const session = require('express-session');
const bcrypt = require('bcrypt');

const app = express();
const db = require('./database/db');

app.use(cors({
    origin: true,
    credentials: true
}));

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(session({
    secret: "ceramic_secret_key",
    resave: false,
    saveUninitialized: false,
    cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: false,
    maxAge: 24 * 60 * 60 * 1000
}
}));
app.use(express.static(path.join(__dirname, 'public')));


app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/products', (req, res) => {
    db.query("SELECT * FROM products", (err, result) => {
        if (err) return res.status(500).json({ success: false });
        res.json(result);
    });
});

app.post('/register', async (req, res) => {
    const { full_name, email, password } = req.body;

    if (!full_name || !email || !password)
        return res.send("All fields required");

    db.query("SELECT * FROM customers WHERE email = ?", [email], async (err, result) => {
        if (result.length > 0) return res.send("Email already exists");

        const hashedPassword = await bcrypt.hash(password, 10);

        db.query(
            "INSERT INTO customers (full_name, email, password) VALUES (?, ?, ?)",
            [full_name, email, hashedPassword],
            (err) => {
                if (err) return res.send("Registration failed");
                res.send("Registration successful");
            }
        );
    });
});

app.post('/login', (req, res) => {
    const { email, password } = req.body;

    db.query("SELECT * FROM customers WHERE email = ?", [email], async (err, result) => {
        if (result.length === 0) return res.send("User not found");

        const customer = result[0];
        const match = await bcrypt.compare(password, customer.password);

        if (!match) return res.send("Incorrect password");

        req.session.customer_id = customer.customer_id;
        req.session.save();
        req.session.customer_name = customer.full_name;

        res.json({
    message: "Login successful",
    customer_name: customer.full_name
});
    });
});

app.get('/logout', (req, res) => {
    req.session.destroy(() => {
        res.redirect('/?logout=success');
    });
});

app.get('/session', (req, res) => {
    if (req.session.customer_id) {
        res.json({
            loggedIn: true,
            customer_name: req.session.customer_name
        });
    } else {
        res.json({ loggedIn: false });
    }
});

app.post('/cart/add', (req, res) => {
    if (!req.session.customer_id)
        return res.status(401).send("Please login first");

    const customerId = req.session.customer_id;
    const { product_id, quantity } = req.body;
const qty = quantity && quantity > 0 ? quantity : 1;

    db.query(
        "SELECT * FROM cart WHERE customer_id = ? AND product_id = ?",
        [customerId, product_id],
        (err, result) => {
            if (err) return res.status(500).send("DB error");

            if (result.length > 0) {
                db.query(
    "UPDATE cart SET quantity = quantity + ? WHERE customer_id = ? AND product_id = ?",
    [qty, customerId, product_id],
    () => res.send("Cart updated successfully")
);} else {
                db.query(
    "INSERT INTO cart (customer_id, product_id, quantity) VALUES (?, ?, ?)",
    [customerId, product_id, qty],
    () => res.send("Added to cart successfully")
);
            }
        }
    );
});
app.post('/buy-now', (req, res) => {

    if (!req.session.customer_id)
        return res.status(401).send("Please login first");

    const customerId = req.session.customer_id;

    const { product_id, quantity, name, phone, address } = req.body;

    const qty = quantity || 1;

    
    db.query(
        "DELETE FROM cart WHERE customer_id = ?",
        [customerId],
        () => {

            db.query(
                "INSERT INTO cart (customer_id, product_id, quantity) VALUES (?, ?, ?)",
                [customerId, product_id, qty],
                (err) => {

                    if (err) return res.status(500).send("Cart insert failed");

                    
                    db.query(
                        "CALL place_order(?, ?, ?, ?)",
                        [customerId, name, phone, address],
                        (err) => {

                            
                            db.query(
                                "DELETE FROM cart WHERE customer_id = ?",
                                [customerId]
                            );

                            if (err) return res.status(500).send("Order failed");

                            res.send("Buy now order placed");
                        }
                    );
                }
            );
        }
    );
});
app.get('/cart', (req, res) => {
    if (!req.session.customer_id)
        return res.status(401).send("Please login first");

    db.query(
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
        [req.session.customer_id],
        (err, result) => {
            if (err) return res.status(500).send("Error fetching cart");
            res.json(result);
        }
    );
});

app.get('/cart/count', (req, res) => {
    if (!req.session.customer_id)
        return res.json({ count: 0 });

    db.query(
        "SELECT SUM(quantity) AS count FROM cart WHERE customer_id = ?",
        [req.session.customer_id],
        (err, result) => {
            if (err) return res.status(500).json({ count: 0 });

            res.json({
                count: Number(result[0].count) || 0
            });
        }
    );
});

app.post('/cart/update', (req, res) => {
    if (!req.session.customer_id)
        return res.status(401).send("Please login first");

    const customerId = req.session.customer_id;
    const { product_id, action } = req.body;

    let sql;

    if (action === "increase") {
        sql = `
            UPDATE cart
            SET quantity = quantity + 1
            WHERE customer_id = ? AND product_id = ?
        `;
    } else if (action === "decrease") {
        sql = `
            UPDATE cart
            SET quantity = GREATEST(quantity - 1, 0)
            WHERE customer_id = ? AND product_id = ?
        `;
    } else {
        return res.status(400).send("Invalid action");
    }

    db.query(sql, [customerId, product_id], (err) => {
        if (err) return res.status(500).send("Update failed");

        db.query(
            "DELETE FROM cart WHERE customer_id = ? AND quantity <= 0",
            [customerId]
        );

        res.send("Cart updated");
    });
});

app.post('/order/place', (req, res) => {
    const customerId = req.session.customer_id;

    if (!customerId)
        return res.status(401).send("Please login first");

    const { name, phone, address } = req.body;

    db.query(
        "CALL place_order(?, ?, ?, ?)",
        [customerId, name, phone, address],
        (err, result) => {
            if (err) {
                console.log(err);
                return res.status(400).send(err.sqlMessage || "Order failed");
            }

            res.send("Order placed successfully");
        }
    );
});
app.get('/my-orders', (req, res) => {

    const customerId = req.session.customer_id;

    if (!customerId)
        return res.status(401).send("Please login first");

    const sql = `
SELECT
    o.order_id,
    o.name,
    o.phone,
    o.address,
    o.status,
    o.created_at,
    o.total_amount,
    oi.product_id,
    oi.quantity,
    p.product_name,
    p.price,
    p.image_url
FROM orders o
JOIN order_items oi
ON o.order_id = oi.order_id
JOIN products p
ON oi.product_id = p.product_id
WHERE o.customer_id = ?
ORDER BY o.order_id DESC
`;
    db.query(sql, [customerId], (err, result) => {

        if (err) return res.status(500).send("Error fetching orders");

        const orders = {};

        result.forEach(row => {

            if (!orders[row.order_id]) {
                orders[row.order_id] = {
    order_id: row.order_id,
    name: row.name,
    phone: row.phone,
    address: row.address,
    status: row.status,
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

        });

        res.json(Object.values(orders));
    });
});
const PORT = 3000;

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});