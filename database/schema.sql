CREATE DATABASE IF NOT EXISTS ceramicstudio;
USE ceramicstudio;

CREATE TABLE IF NOT EXISTS customers (
  customer_id INT NOT NULL AUTO_INCREMENT,
  full_name VARCHAR(100) NOT NULL,
  email VARCHAR(100) NOT NULL,
  password VARCHAR(255) NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'customer',
  PRIMARY KEY (customer_id),
  UNIQUE KEY uq_customers_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS products (
  product_id INT NOT NULL AUTO_INCREMENT,
  product_name VARCHAR(100) NOT NULL,
  description TEXT,
  price DECIMAL(10,2) NOT NULL,
  stock INT NOT NULL DEFAULT 100,
  image_url TEXT,
  PRIMARY KEY (product_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS cart (
  cart_id INT NOT NULL AUTO_INCREMENT,
  customer_id INT NOT NULL,
  product_id INT NOT NULL,
  quantity INT NOT NULL DEFAULT 1,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (cart_id),
  KEY idx_cart_customer (customer_id),
  KEY idx_cart_product (product_id),
  CONSTRAINT fk_cart_customer FOREIGN KEY (customer_id) REFERENCES customers (customer_id) ON DELETE CASCADE,
  CONSTRAINT fk_cart_product FOREIGN KEY (product_id) REFERENCES products (product_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS orders (
  order_id INT NOT NULL AUTO_INCREMENT,
  customer_id INT NOT NULL,
  name VARCHAR(100) NOT NULL,
  phone VARCHAR(20) NOT NULL,
  address TEXT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'placed',
  payment_method VARCHAR(20) NOT NULL DEFAULT 'cod',
  payment_status VARCHAR(20) NOT NULL DEFAULT 'pending',
  payment_ref VARCHAR(64) DEFAULT NULL,
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  total_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  PRIMARY KEY (order_id),
  KEY idx_orders_customer (customer_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS order_items (
  order_item_id INT NOT NULL AUTO_INCREMENT,
  order_id INT NOT NULL,
  product_id INT NOT NULL,
  quantity INT NOT NULL,
  PRIMARY KEY (order_item_id),
  KEY idx_order_items_order (order_id),
  KEY idx_order_items_product (product_id),
  CONSTRAINT fk_order_items_order FOREIGN KEY (order_id) REFERENCES orders (order_id) ON DELETE CASCADE,
  CONSTRAINT fk_order_items_product FOREIGN KEY (product_id) REFERENCES products (product_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS stock_log (
  log_id INT NOT NULL AUTO_INCREMENT,
  product_id INT DEFAULT NULL,
  old_stock INT DEFAULT NULL,
  new_stock INT DEFAULT NULL,
  change_qty INT DEFAULT NULL,
  log_time TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (log_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS order_log (
  log_id INT NOT NULL AUTO_INCREMENT,
  order_id INT DEFAULT NULL,
  customer_id INT DEFAULT NULL,
  action VARCHAR(50) DEFAULT NULL,
  log_time TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (log_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

DROP TRIGGER IF EXISTS check_stock_before_order;
DROP TRIGGER IF EXISTS reduce_stock_after_order;
DROP TRIGGER IF EXISTS after_order_insert;

DELIMITER ;;
CREATE TRIGGER check_stock_before_order
BEFORE INSERT ON order_items
FOR EACH ROW
BEGIN
    DECLARE current_stock INT;
    SELECT stock INTO current_stock FROM products WHERE product_id = NEW.product_id;
    IF current_stock IS NULL THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Product not found';
    END IF;
    IF current_stock < NEW.quantity THEN
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Not enough stock available';
    END IF;
END;;

CREATE TRIGGER reduce_stock_after_order
AFTER INSERT ON order_items
FOR EACH ROW
BEGIN
    DECLARE oldStock INT;
    SELECT stock INTO oldStock FROM products WHERE product_id = NEW.product_id;
    UPDATE products SET stock = stock - NEW.quantity WHERE product_id = NEW.product_id;
    INSERT INTO stock_log (product_id, old_stock, new_stock, change_qty)
    VALUES (NEW.product_id, oldStock, oldStock - NEW.quantity, NEW.quantity);
END;;

CREATE TRIGGER after_order_insert
AFTER INSERT ON orders
FOR EACH ROW
BEGIN
    INSERT INTO order_log (order_id, customer_id, action)
    VALUES (NEW.order_id, NEW.customer_id, 'ORDER PLACED');
END;;
DELIMITER ;

INSERT INTO products (product_id, product_name, description, price, stock, image_url)
VALUES
  (1, 'Aura Bloom Vase', 'Modern aesthetic ceramic vase for home decor', 750.00, 12, '/images/image1.jpg'),
  (2, 'Zen Sip Cup', 'Minimalist handcrafted ceramic cup for daily use', 350.00, 6, '/images/image2.jpg'),
  (3, 'Earth Curve Bowl', 'Elegant modern bowl for dining and serving', 500.00, 10, '/images/image3.jpg'),
  (4, 'Celestial Tea Set', 'Elegant ceramic tea set with modern finish', 900.00, 14, 'https://images.unsplash.com/photo-1514228742587-6b1558fcca3d'),
  (5, 'Terra Serving Bowl', 'Large serving bowl for modern dining', 700.00, 20, 'https://images.unsplash.com/photo-1610701596007-11502861dcfa?auto=format&fit=crop&w=800&q=80'),
  (6, 'Rustic Flower Vase', 'Vintage-style decorative vase', 800.00, 18, 'https://images.unsplash.com/photo-1519710164239-da123dc03ef4')
ON DUPLICATE KEY UPDATE
  product_name = VALUES(product_name);
