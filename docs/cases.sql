-- Trama · Follow-up questions for the three starter canvases
-- Open the corresponding example and click Review query on the note.
-- Run the entire SELECT on the full scope.

-- 1 · NYC taxis · Does daily demand in Midtown change on weekends?
SELECT CASE WHEN ISODOW(pickup) <= 5 THEN 'Weekdays'
            ELSE 'Weekend' END AS period,
       COUNT(DISTINCT CAST(pickup AS DATE)) AS days,
       COUNT(*) AS trips,
       ROUND(COUNT(*) / COUNT(DISTINCT CAST(pickup AS DATE)), 1) AS trips_per_day
FROM data
WHERE zone = 'Midtown'
GROUP BY 1
ORDER BY 4 DESC, 1;

-- 2 · Sales by category · How much technology revenue has an unknown return status?
SELECT CASE WHEN "returned" IS TRUE THEN 'Returned'
            WHEN "returned" IS FALSE THEN 'Kept'
            ELSE 'Unclassified' END AS status,
       COUNT(*) AS orders,
       SUM(amount) AS total_amount
FROM data
WHERE "category" = 'Technology'
GROUP BY 1
ORDER BY 3 DESC, 1;

-- 3 · Sensor network · Which sensor in the East has the highest alert rate?
SELECT sensor,
       COUNT(*) AS records,
       COUNT(*) - COUNT(temperature) AS missing_temperature,
       COUNTIF(alert) AS alerts,
       ROUND(100.0 * COUNTIF(alert) / COUNT(*), 2) AS percentage
FROM data
WHERE sector = 'East'
GROUP BY 1
ORDER BY 5 DESC, 1;
