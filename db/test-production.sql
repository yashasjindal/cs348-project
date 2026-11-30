-- Feature queries run against the production database (smartcart_prod, built by db/production/).
-- Same query templates as the report and test-sample.sql, with production pids/vids.
-- pids come from the Project Hammer snapshot of 2026-11-14 (hammer-5-csv.zip); a newer snapshot
-- renumbers products, so pick new pids with the query at the bottom of this file.
-- Regenerate the output with:
--   MYSQL_PWD=smartcart_dev mysql -u smartcart smartcart_prod -t -vvv --skip-comments < db/test-production.sql > db/test-production.out

-- Table sizes
SELECT 'StatCan' AS tbl, COUNT(*) AS `rows` FROM StatCan
UNION ALL SELECT 'StatCanPriceHistory', COUNT(*) FROM StatCanPriceHistory
UNION ALL SELECT 'Product', COUNT(*) FROM Product
UNION ALL SELECT 'Vendor', COUNT(*) FROM Vendor
UNION ALL SELECT 'Sells', COUNT(*) FROM Sells
UNION ALL SELECT 'PriceHistory', COUNT(*) FROM PriceHistory;

-- Feature 1: Search and filter groceries (keyword 'milk', no brand/category filter).
-- Same query as backend/src/routes/products.js: the app shows 4 results per page
-- (LIMIT 4 OFFSET (page - 1) * 4) and runs a COUNT with the same conditions for the page count.
-- Page 1:
SELECT p.pid, p.name, p.brand, p.quantity, p.unit, p.category, v.vid, v.name AS vendor, s.price
FROM Product p
JOIN Sells s ON s.pid = p.pid
JOIN Vendor v ON v.vid = s.vid
WHERE p.name LIKE CONCAT('%', 'milk', '%')
  AND (NULL IS NULL OR p.brand = NULL)
  AND (NULL IS NULL OR p.category = NULL)
ORDER BY p.name, s.price, p.pid, v.vid
LIMIT 4 OFFSET 0;

-- Page 2:
SELECT p.pid, p.name, p.brand, p.quantity, p.unit, p.category, v.vid, v.name AS vendor, s.price
FROM Product p
JOIN Sells s ON s.pid = p.pid
JOIN Vendor v ON v.vid = s.vid
WHERE p.name LIKE CONCAT('%', 'milk', '%')
  AND (NULL IS NULL OR p.brand = NULL)
  AND (NULL IS NULL OR p.category = NULL)
ORDER BY p.name, s.price, p.pid, v.vid
LIMIT 4 OFFSET 4;

-- Total results, for the page count:
SELECT COUNT(*) AS total
FROM Product p
JOIN Sells s ON s.pid = p.pid
JOIN Vendor v ON v.vid = s.vid
WHERE p.name LIKE CONCAT('%', 'milk', '%')
  AND (NULL IS NULL OR p.brand = NULL)
  AND (NULL IS NULL OR p.category = NULL);

-- Feature 1 with filters: keyword 'peanut butter', brand 'Jif', category 'Pantry', page 1
SELECT p.pid, p.name, p.brand, p.quantity, p.unit, p.category, v.vid, v.name AS vendor, s.price
FROM Product p
JOIN Sells s ON s.pid = p.pid
JOIN Vendor v ON v.vid = s.vid
WHERE p.name LIKE CONCAT('%', 'peanut butter', '%')
  AND ('Jif' IS NULL OR p.brand = 'Jif')
  AND ('Pantry' IS NULL OR p.category = 'Pantry')
ORDER BY p.name, s.price, p.pid, v.vid
LIMIT 4 OFFSET 0;

SELECT COUNT(*) AS total
FROM Product p
JOIN Sells s ON s.pid = p.pid
JOIN Vendor v ON v.vid = s.vid
WHERE p.name LIKE CONCAT('%', 'peanut butter', '%')
  AND ('Jif' IS NULL OR p.brand = 'Jif')
  AND ('Pantry' IS NULL OR p.category = 'Pantry');

-- Feature 2: Shopping basket at a selected retailer (Metro, vid 3)
-- 5602 Heinz Tomato Ketchup 1 L, 7312 Jif Crunchy Peanut Butter 1 kg, 1887 Unico Diced Tomatoes 796 mL
WITH BasketItems AS (
    SELECT 5602 AS pid, 1 AS cart_quantity
    UNION
    SELECT 7312, 2
    UNION
    SELECT 1887, 1
)
SELECT p.name, b.cart_quantity, s.price AS unit_price, b.cart_quantity * s.price AS subtotal
FROM BasketItems b JOIN Product p ON b.pid = p.pid JOIN Sells s ON p.pid = s.pid
WHERE s.vid = 3;

-- Feature 3: Receipt with a Canadian (StatCan) benchmark, same basket at Metro
WITH BasketItems AS (
    SELECT 5602 AS pid, 1 AS cart_quantity
    UNION
    SELECT 7312, 1
    UNION
    SELECT 1887, 1
)
SELECT p.name, b.cart_quantity, s.price AS unit_price, b.cart_quantity * s.price AS subtotal,
       sc.price AS benchmark_price, b.cart_quantity * sc.price AS benchmark_subtotal
FROM BasketItems b JOIN Product p ON b.pid = p.pid JOIN Sells s ON p.pid = s.pid
     LEFT JOIN StatCan sc ON p.sid = sc.sid
WHERE s.vid = 3;

-- Feature 4: Compare basket totals across retailers (only retailers that stock every item)
WITH BasketItems AS (
    SELECT 5602 AS pid, 1 AS cart_quantity
    UNION
    SELECT 7312, 1
    UNION
    SELECT 1887, 1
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
WHERE p.pid IN (5602, 7312, 1887)
ORDER BY p.pid, v.vid;

-- Feature 5a: Create an account. The production data has no app users yet, so this signs up a
-- test account and removes it at the end, leaving the database unchanged. The app creates the
-- user's one basket in the same transaction (backend/src/routes/auth.js).
-- (The hash is a real bcrypt hash of the test password 'alice-sample-pw'.)
START TRANSACTION;
INSERT INTO User (username, password_hash)
VALUES ('alice', '$2b$10$WZFKudfjvIr3qdKudJbuFu63QDBzokqxSlDk.6NmSj3tEVQSDb.ZW');
INSERT INTO Basket (uid) VALUES (LAST_INSERT_ID());
COMMIT;

SELECT u.uid, u.username, b.bid
FROM User u JOIN Basket b ON b.uid = u.uid
WHERE u.username = 'alice';

-- Feature 5b: Log in. The app fetches the stored hash by username and checks the typed
-- password against it.
SELECT uid, username, password_hash FROM User WHERE username = 'alice';

-- Saved basket (backend/src/routes/basket.js), on alice's basket from 5a. The app passes the
-- session's uid and the clicked pid as parameters; here uid and bid are user variables because
-- they come from AUTO_INCREMENT.
SELECT u.uid, b.bid INTO @uid, @bid FROM User u JOIN Basket b ON b.uid = u.uid WHERE u.username = 'alice';

-- "+" on 5602 Heinz Tomato Ketchup, not in the basket yet: check the 100-product limit, then insert.
-- FOR UPDATE locks alice's basket row, so edits from two tabs take turns.
START TRANSACTION;
SELECT bid FROM Basket WHERE uid = @uid FOR UPDATE;
SELECT quantity FROM BasketItem WHERE bid = @bid AND pid = 5602;
SELECT COUNT(*) AS count FROM BasketItem WHERE bid = @bid;
INSERT INTO BasketItem (bid, pid, quantity) VALUES (@bid, 5602, 1);
UPDATE Basket SET updated_at = CURRENT_TIMESTAMP WHERE bid = @bid;
COMMIT;

-- "+" on 7312 Jif Crunchy Peanut Butter, the same way.
START TRANSACTION;
SELECT bid FROM Basket WHERE uid = @uid FOR UPDATE;
SELECT quantity FROM BasketItem WHERE bid = @bid AND pid = 7312;
SELECT COUNT(*) AS count FROM BasketItem WHERE bid = @bid;
INSERT INTO BasketItem (bid, pid, quantity) VALUES (@bid, 7312, 1);
UPDATE Basket SET updated_at = CURRENT_TIMESTAMP WHERE bid = @bid;
COMMIT;

-- "+" on 5602 again: it is already in the basket at quantity 1, so it is updated to 2.
START TRANSACTION;
SELECT bid FROM Basket WHERE uid = @uid FOR UPDATE;
SELECT quantity FROM BasketItem WHERE bid = @bid AND pid = 5602;
UPDATE BasketItem SET quantity = 2 WHERE bid = @bid AND pid = 5602;
UPDATE Basket SET updated_at = CURRENT_TIMESTAMP WHERE bid = @bid;
COMMIT;

-- Load the basket, as every page does (GET /api/basket).
SELECT p.pid, p.name, p.quantity AS size, p.unit, i.quantity
FROM Basket b
JOIN BasketItem i ON i.bid = b.bid
JOIN Product p ON p.pid = i.pid
WHERE b.uid = @uid
ORDER BY p.name, p.pid;

-- "-" on 7312 at quantity 1: the new quantity is 0, so the row is deleted.
START TRANSACTION;
SELECT bid FROM Basket WHERE uid = @uid FOR UPDATE;
SELECT quantity FROM BasketItem WHERE bid = @bid AND pid = 7312;
DELETE FROM BasketItem WHERE bid = @bid AND pid = 7312;
UPDATE Basket SET updated_at = CURRENT_TIMESTAMP WHERE bid = @bid;
COMMIT;

SELECT p.pid, p.name, p.quantity AS size, p.unit, i.quantity
FROM Basket b
JOIN BasketItem i ON i.bid = b.bid
JOIN Product p ON p.pid = i.pid
WHERE b.uid = @uid
ORDER BY p.name, p.pid;

-- Remove the test account; ON DELETE CASCADE removes its basket and basket items too.
DELETE FROM User WHERE username = 'alice';
SELECT COUNT(*) AS users, (SELECT COUNT(*) FROM Basket) AS baskets,
       (SELECT COUNT(*) FROM BasketItem) AS basket_items
FROM User;

-- Helper (not a feature): the products stocked by the most retailers, for choosing basket pids
SELECT p.pid, p.name, p.brand, p.quantity, p.unit, COUNT(*) AS retailers
FROM Product p JOIN Sells s ON s.pid = p.pid
GROUP BY p.pid, p.name, p.brand, p.quantity, p.unit
ORDER BY retailers DESC, p.pid
LIMIT 10;
