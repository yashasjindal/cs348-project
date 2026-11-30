-- Sample queries for each feature, run against the sample database (db/sample-data.sql).
-- Run db/reset.sh first: feature 5 adds a user, so a second run would hit the UNIQUE username.
-- Regenerate the output with:
--   db/reset.sh && MYSQL_PWD=smartcart_dev mysql -u smartcart smartcart -t -vvv --skip-comments < db/test-sample.sql > db/test-sample.out

-- Feature 1: Search and filter groceries (keyword 'milk', no brand/category filter)
SELECT p.pid, p.name, p.brand, p.quantity, p.unit, p.category, s.price, r.name AS retailer
FROM Product p, Sells s, Vendor r
WHERE p.pid = s.pid AND s.vid = r.vid AND p.name LIKE '%milk%'
  AND (NULL IS NULL OR p.category = NULL) AND (NULL IS NULL OR p.brand = NULL)
ORDER BY p.name, p.pid, r.name;

-- Feature 2: Shopping basket at a selected retailer (Walmart, vid 1)
WITH BasketItems AS (
    SELECT 101 AS pid, 1 AS cart_quantity
    UNION
    SELECT 102, 2
    UNION
    SELECT 103, 1
)
SELECT p.name, b.cart_quantity, s.price AS unit_price, b.cart_quantity * s.price AS subtotal
FROM BasketItems b JOIN Product p ON b.pid = p.pid JOIN Sells s ON p.pid = s.pid
WHERE s.vid = 1;

-- Feature 3: Receipt with a Canadian (StatCan) benchmark
WITH BasketItems AS (
    SELECT 101 AS pid, 1 AS cart_quantity
    UNION
    SELECT 102, 1
    UNION
    SELECT 103, 1
)
SELECT p.name, b.cart_quantity, s.price AS unit_price, b.cart_quantity * s.price AS subtotal,
       sc.price AS benchmark_price, b.cart_quantity * sc.price AS benchmark_subtotal
FROM BasketItems b JOIN Product p ON b.pid = p.pid JOIN Sells s ON p.pid = s.pid
     LEFT JOIN StatCan sc ON p.sid = sc.sid
WHERE s.vid = 1;

-- Feature 4: Compare basket totals across retailers (only retailers that stock every item)
WITH BasketItems AS (
    SELECT 101 AS pid, 1 AS cart_quantity
    UNION
    SELECT 102, 1
    UNION
    SELECT 103, 1
)
SELECT v.name AS retailer, SUM(b.cart_quantity * s.price) AS total_cost
FROM BasketItems b, Sells s, Vendor v
WHERE b.pid = s.pid AND s.vid = v.vid
GROUP BY v.vid, v.name
HAVING COUNT(DISTINCT b.pid) = (SELECT COUNT(DISTINCT pid) FROM BasketItems)
ORDER BY total_cost ASC;

-- Feature 4, as the app runs it (backend/src/routes/compare.js): each basket product's price at
-- every vendor, NULL where the vendor doesn't sell it. The app adds up each store's total from these rows.
SELECT p.pid, p.name, p.quantity AS pack_quantity, p.unit, v.vid, v.name AS retailer, s.price,
       MIN(s.price) OVER (PARTITION BY p.pid) AS lowest_price
FROM Product p CROSS JOIN Vendor v
     LEFT JOIN Sells s ON s.pid = p.pid AND s.vid = v.vid
WHERE p.pid IN (101, 102, 103)
ORDER BY p.pid, v.vid;

-- Feature 5a: Create an account. The app hashes the password (bcrypt) before the INSERT;
-- uid is generated. 'alice' and 'bob' already exist in the sample data, so sign up 'carol'
-- (the hash is a real bcrypt hash of the test password 'carol-sample-pw').
-- The app creates the user's one basket in the same transaction.
START TRANSACTION;
INSERT INTO User (username, password_hash)
VALUES ('carol', '$2b$10$jmiqauwe9IxFHqtUCFIjI.BNTuBwI03DIx6Usrr3WQaRKo7idksHm');
INSERT INTO Basket (uid) VALUES (LAST_INSERT_ID());
COMMIT;

SELECT u.uid, u.username, b.bid
FROM User u JOIN Basket b ON b.uid = u.uid
WHERE u.username = 'carol';

-- Feature 5b: Log in. The app fetches the stored hash by username and checks the typed
-- password against it; a username with no row means "wrong username or password".
SELECT uid, username, password_hash FROM User WHERE username = 'alice';

-- Saved basket (backend/src/routes/basket.js), on carol's basket from 5a.
-- The app passes the session's uid and the clicked pid as parameters; here uid and bid
-- are user variables because they come from AUTO_INCREMENT.
SELECT u.uid, b.bid INTO @uid, @bid
FROM User u
JOIN Basket b ON b.uid = u.uid
WHERE u.username = 'carol';

-- "+" on product 101, not in the basket yet: check the 100-product limit, then insert.
-- FOR UPDATE locks carol's basket row, so edits from two tabs take turns.
START TRANSACTION;
SELECT bid FROM Basket WHERE uid = @uid FOR UPDATE;
SELECT quantity FROM BasketItem WHERE bid = @bid AND pid = 101;
SELECT COUNT(*) AS count FROM BasketItem WHERE bid = @bid;
INSERT INTO BasketItem (bid, pid, quantity) VALUES (@bid, 101, 1);
UPDATE Basket SET updated_at = CURRENT_TIMESTAMP WHERE bid = @bid;
COMMIT;

-- "+" on product 102, the same way.
START TRANSACTION;
SELECT bid FROM Basket WHERE uid = @uid FOR UPDATE;
SELECT quantity FROM BasketItem WHERE bid = @bid AND pid = 102;
SELECT COUNT(*) AS count FROM BasketItem WHERE bid = @bid;
INSERT INTO BasketItem (bid, pid, quantity) VALUES (@bid, 102, 1);
UPDATE Basket SET updated_at = CURRENT_TIMESTAMP WHERE bid = @bid;
COMMIT;

-- "+" on product 101 again: it is already in the basket at quantity 1, so it is updated to 2.
START TRANSACTION;
SELECT bid FROM Basket WHERE uid = @uid FOR UPDATE;
SELECT quantity FROM BasketItem WHERE bid = @bid AND pid = 101;
UPDATE BasketItem SET quantity = 2 WHERE bid = @bid AND pid = 101;
UPDATE Basket SET updated_at = CURRENT_TIMESTAMP WHERE bid = @bid;
COMMIT;

-- Load the basket, as every page does (GET /api/basket).
SELECT p.pid, p.name, p.quantity AS size, p.unit, i.quantity
FROM Basket b
JOIN BasketItem i ON i.bid = b.bid
JOIN Product p ON p.pid = i.pid
WHERE b.uid = @uid
ORDER BY p.name, p.pid;

-- "-" on product 102 at quantity 1: the new quantity is 0, so the row is deleted.
START TRANSACTION;
SELECT bid FROM Basket WHERE uid = @uid FOR UPDATE;
SELECT quantity FROM BasketItem WHERE bid = @bid AND pid = 102;
DELETE FROM BasketItem WHERE bid = @bid AND pid = 102;
UPDATE Basket SET updated_at = CURRENT_TIMESTAMP WHERE bid = @bid;
COMMIT;

SELECT p.pid, p.name, p.quantity AS size, p.unit, i.quantity
FROM Basket b
JOIN BasketItem i ON i.bid = b.bid
JOIN Product p ON p.pid = i.pid
WHERE b.uid = @uid
ORDER BY p.name, p.pid;

-- Remove the test account; ON DELETE CASCADE removes its basket and basket items too.
DELETE FROM User WHERE username = 'carol';

SELECT COUNT(*) AS users, (SELECT COUNT(*) FROM Basket) AS baskets,
       (SELECT COUNT(*) FROM BasketItem) AS basket_items
FROM User;