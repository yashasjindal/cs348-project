-- Adversarial tests (R14): for two features, the query the app runs next to a plausible wrong
-- version, on a tiny instance where the two return different results.
-- Each case builds its own instance in empty temporary copies of the tables (same columns, types
-- and NULL rules). A temporary table hides the real table of the same name for this session only,
-- so the database's own data is never read or changed. Regenerate the output with:
--   MYSQL_PWD=smartcart_dev mysql -u smartcart smartcart -t -vvv --skip-comments < db/test-edge.sql > db/test-edge.out

CREATE TEMPORARY TABLE StatCan SELECT * FROM StatCan LIMIT 0;
CREATE TEMPORARY TABLE Vendor  SELECT * FROM Vendor  LIMIT 0;
CREATE TEMPORARY TABLE Product SELECT * FROM Product LIMIT 0;
CREATE TEMPORARY TABLE Sells   SELECT * FROM Sells   LIMIT 0;


-- ============================================================================================
-- Case 1. Feature 1 (search and filter): NULL handling in the optional filters.
-- A blank brand or category filter is sent as NULL and means "no filter". The final query
-- (backend/src/routes/products.js) writes each filter as (? IS NULL OR column = ?).
-- The app shows 4 results per page; both queries below fetch page 1 (LIMIT 4 OFFSET 0).
-- The wrong version uses the common shortcut column = COALESCE(?, column). With no filter it
-- becomes brand = brand, which is UNKNOWN when brand is NULL, so unbranded products vanish from
-- every unfiltered search. Filtering by a brand gives the same rows either way, which is why
-- this slips past an ordinary test.
-- Instance: 10 rows. '2% Milk Bag' has no brand (Product.brand is NULL for unbranded items).
-- ============================================================================================
INSERT INTO StatCan (sid, name, quantity, unit, price, reference_month) VALUES
    (1, 'Milk, 2 litres', 2.000, 'L', 5.50, '2026-08-01');
INSERT INTO Vendor (vid, name) VALUES
    (1, 'Walmart'), (2, 'No Frills');
INSERT INTO Product (pid, sid, name, brand, quantity, unit, category) VALUES
    (101, 1, 'Lactantia 2% Milk', 'Lactantia', 2.000, 'L', 'Dairy'),
    (102, 1, 'Neilson 2% Milk',   'Neilson',   2.000, 'L', 'Dairy'),
    (103, 1, '2% Milk Bag',       NULL,        4.000, 'L', 'Dairy');
INSERT INTO Sells (vid, pid, price) VALUES
    (1, 101, 5.29), (2, 101, 5.49), (1, 102, 5.19), (2, 103, 6.49);

-- 1a. Final query: search 'milk', no brand or category filter, page 1. Expect 4 rows,
-- including the bag.
SELECT p.pid, p.name, p.brand, v.name AS vendor, s.price
FROM Product p
JOIN Sells s ON s.pid = p.pid
JOIN Vendor v ON v.vid = s.vid
WHERE p.name LIKE CONCAT('%', 'milk', '%')
  AND (NULL IS NULL OR p.brand = NULL)
  AND (NULL IS NULL OR p.category = NULL)
ORDER BY p.name, s.price, p.pid, v.vid
LIMIT 4 OFFSET 0;

-- 1b. Wrong version, same search: 3 rows. The unbranded '2% Milk Bag' is missing, and since
-- the count query uses the same conditions, the page also reports one product fewer in total.
SELECT p.pid, p.name, p.brand, v.name AS vendor, s.price
FROM Product p
JOIN Sells s ON s.pid = p.pid
JOIN Vendor v ON v.vid = s.vid
WHERE p.name LIKE CONCAT('%', 'milk', '%')
  AND p.brand = COALESCE(NULL, p.brand)
  AND p.category = COALESCE(NULL, p.category)
ORDER BY p.name, s.price, p.pid, v.vid
LIMIT 4 OFFSET 0;

-- 1c, 1d. Filtering by brand 'Lactantia': the final and wrong versions agree (2 rows each), so a
-- test that only tries a brand filter would pass the wrong version.
SELECT 'final' AS version, COUNT(*) AS `rows`
FROM Product p JOIN Sells s ON s.pid = p.pid JOIN Vendor v ON v.vid = s.vid
WHERE p.name LIKE CONCAT('%', 'milk', '%')
  AND ('Lactantia' IS NULL OR p.brand = 'Lactantia')
  AND (NULL IS NULL OR p.category = NULL);

SELECT 'wrong' AS version, COUNT(*) AS `rows`
FROM Product p JOIN Sells s ON s.pid = p.pid JOIN Vendor v ON v.vid = s.vid
WHERE p.name LIKE CONCAT('%', 'milk', '%')
  AND p.brand = COALESCE('Lactantia', p.brand)
  AND p.category = COALESCE(NULL, p.category);

DELETE FROM Sells;
DELETE FROM Product;
DELETE FROM Vendor;
DELETE FROM StatCan;


-- ============================================================================================
-- Case 2. Feature 4 (compare stores): outer join, a condition in ON versus WHERE.
-- The final query (backend/src/routes/compare.js) pairs every basket product with every vendor
-- and LEFT JOINs Sells ON both pid and vid, so a vendor that doesn't sell a product still gets a
-- row, with price NULL. That is how the page shows what each store is missing.
-- The wrong version moves s.vid = v.vid from ON to WHERE. The LEFT JOIN still runs, but WHERE
-- then compares NULL = v.vid for the unmatched rows, which is UNKNOWN, so they are dropped and
-- the outer join quietly becomes an inner join. No Frills' missing butter disappears, and
-- Sobeys, which sells none of the basket, disappears from the comparison altogether.
-- Instance: 17 rows. Basket = milk (201), eggs (202), butter (203).
-- Walmart sells all three, No Frills has no butter, Sobeys sells only bread (204).
-- ============================================================================================
INSERT INTO StatCan (sid, name, quantity, unit, price, reference_month) VALUES
    (1, 'Milk, 2 litres',         2.000,   'L',  5.50, '2026-08-01'),
    (2, 'Eggs, 1 dozen',          12.000,  'ea', 4.50, '2026-08-01'),
    (3, 'Butter, 454 grams',      454.000, 'g',  7.36, '2026-08-01'),
    (4, 'White bread, 675 grams', 675.000, 'g',  3.95, '2026-08-01');
INSERT INTO Vendor (vid, name) VALUES
    (1, 'Walmart'), (2, 'No Frills'), (3, 'Sobeys');
INSERT INTO Product (pid, sid, name, brand, quantity, unit, category) VALUES
    (201, 1, 'Lactantia 2% Milk',         'Lactantia',      2.000,   'L',  'Dairy'),
    (202, 2, 'Large Eggs',                'Burnbrae Farms', 12.000,  'ea', 'Dairy'),
    (203, 3, 'Lactantia Unsalted Butter', 'Lactantia',      454.000, 'g',  'Dairy'),
    (204, 4, 'White Bread',               'Wonder',         675.000, 'g',  'Bakery');
INSERT INTO Sells (vid, pid, price) VALUES
    (1, 201, 5.29), (1, 202, 4.29), (1, 203, 6.99),
    (2, 201, 5.49), (2, 202, 3.99),
    (3, 204, 3.49);

-- 2a. Final query: 9 rows (3 products x 3 vendors). Walmart's butter price shows as the lowest;
-- No Frills' butter and all three Sobeys rows have price NULL.
SELECT p.pid, p.name, v.vid, v.name AS retailer, s.price,
       MIN(s.price) OVER (PARTITION BY p.pid) AS lowest_price
FROM Product p
CROSS JOIN Vendor v
LEFT JOIN Sells s ON s.pid = p.pid AND s.vid = v.vid
WHERE p.pid IN (201, 202, 203)
ORDER BY p.pid, v.vid;

-- 2b. Wrong version: 5 rows. Only the pairs a vendor actually sells survive.
SELECT p.pid, p.name, v.vid, v.name AS retailer, s.price,
       MIN(s.price) OVER (PARTITION BY p.pid) AS lowest_price
FROM Product p
CROSS JOIN Vendor v
LEFT JOIN Sells s ON s.pid = p.pid
WHERE p.pid IN (201, 202, 203) AND s.vid = v.vid
ORDER BY p.pid, v.vid;

-- 2c, 2d. What the page builds from each result: one line per store with how many of the 3
-- basket items it stocks. The final version lists Sobeys with 0 of 3; the wrong one has no
-- Sobeys line, so the page can't show that Sobeys carries none of the basket.
SELECT 'final' AS version, v.name AS retailer, COUNT(s.price) AS items_stocked, SUM(s.price) AS total
FROM Product p
CROSS JOIN Vendor v
LEFT JOIN Sells s ON s.pid = p.pid AND s.vid = v.vid
WHERE p.pid IN (201, 202, 203)
GROUP BY v.vid, v.name
ORDER BY v.vid;

SELECT 'wrong' AS version, v.name AS retailer, COUNT(s.price) AS items_stocked, SUM(s.price) AS total
FROM Product p
CROSS JOIN Vendor v
LEFT JOIN Sells s ON s.pid = p.pid
WHERE p.pid IN (201, 202, 203) AND s.vid = v.vid
GROUP BY v.vid, v.name
ORDER BY v.vid;

DELETE FROM Sells;
DELETE FROM Product;
DELETE FROM Vendor;
DELETE FROM StatCan;
