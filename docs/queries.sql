-- Trama · Ten queries for the included synthetic datasets
-- Open the named example and copy one SELECT or WITH statement at a time.
-- Start with a new card and full scope unless a filter is specified.

-- 01 · taxis_nyc · Pickups by zone
-- Midtown leads with 69,931 trips and an average fare of 16.03.
SELECT zone, COUNT(*) AS trips, ROUND(AVG(fare), 2) AS avg_fare
FROM data
GROUP BY zone
ORDER BY trips DESC, zone;

-- 02 · taxis_nyc · Rush hour in Chelsea
-- Chelsea peaks at 17:00 with 3,677 pickups. Midtown peaks at 18:00.
SELECT HOUR(pickup) AS hour, COUNT(*) AS trips
FROM data
WHERE zone = 'Chelsea'
GROUP BY hour
ORDER BY trips DESC, hour;

-- 03 · taxis_nyc · Hourly profile for a branch
-- Click the Chelsea bar. Keep the zone = Chelsea filter on the new card.
-- Choose Line and set X to hour and Y to trips. Without a filter this includes all zones.
SELECT HOUR(pickup) AS hour, COUNT(*) AS trips
FROM data
GROUP BY hour
ORDER BY hour;

-- 04 · taxis_nyc · Weekday and weekend pickups in Midtown
-- There were 49,656 trips on weekdays and 20,275 on weekends. Use cases.sql for daily averages.
SELECT CASE WHEN ISODOW(pickup) <= 5 THEN 'Weekdays'
            ELSE 'Weekend' END AS period,
       COUNT(*) AS trips,
       ROUND(AVG(fare), 2) AS avg_fare
FROM data
WHERE zone = 'Midtown'
GROUP BY 1
ORDER BY trips DESC;

-- 05 · taxis_nyc · How many tips are missing?
-- 61,044 records have a missing tip. A zero tip counts separately.
SELECT COUNT(*) AS trips,
       COUNT(*) - COUNT(tip) AS missing_tip,
       COUNTIF(tip = 0) AS zero_tip
FROM data;

-- 06 · sales · Gross revenue and confirmed non-returns
-- Technology leads both measures. The last column only includes orders marked FALSE.
SELECT "category", SUM(amount) AS gross,
       SUM(amount) FILTER (WHERE "returned" IS FALSE) AS kept
FROM data
GROUP BY 1
ORDER BY gross DESC;

-- 07 · sales · Technology by month
-- December gross revenue is 275,583.33. The date column has no time component.
SELECT MONTH(date) AS month, SUM(amount) AS gross
FROM data
WHERE "category" = 'Technology'
GROUP BY month
ORDER BY month;

-- 08 · sales · Regional ranking
-- The CTE and window run over the full scope.
WITH summary AS (
    SELECT "region", SUM(amount) AS amount
    FROM data
    GROUP BY 1
)
SELECT "region", amount,
       RANK() OVER (ORDER BY amount DESC) AS position
FROM summary
ORDER BY position;

-- 09 · sensors · Reading quality by sector
-- The East has 5,372 missing temperatures and 15,330 alerts.
SELECT sector, COUNT(*) AS readings,
       COUNT(*) - COUNT(temperature) AS nulls,
       COUNTIF(alert) AS alerts
FROM data
GROUP BY sector
ORDER BY alerts DESC, sector;

-- 10 · sensors · Hourly temperatures in the East
-- The hourly average peaks at 29.53 at 14:00 UTC.
SELECT HOUR(recorded_at) AS hour, ROUND(AVG(temperature), 2) AS degrees
FROM data
WHERE sector = 'East'
GROUP BY hour
ORDER BY hour;
