-- Trama · Service logs in requests.parquet
-- Run each query in a new table card with no input filters.
-- Use full results. The synthetic events cover one UTC day.
-- If running in another DuckDB client, set its time zone to UTC.

-- 1 · Which service has the highest proportion of 503 responses?
SELECT service,
       COUNT(*) AS requests,
       COUNTIF(http_status = 503) AS errors_503,
       ROUND(100.0 * COUNTIF(http_status = 503) / COUNT(*), 2) AS percent_503
FROM data
GROUP BY service
ORDER BY percent_503 DESC, service;

-- 2 · When did the error rate spike and what happened to Billing latency?
SELECT HOUR(recorded_at) AS hour_utc,
       COUNTIF(http_status = 503) AS errors_503,
       ROUND(100.0 * COUNTIF(http_status = 503) / COUNT(*), 2) AS percent_503,
       ROUND(AVG(latency_ms), 1) AS avg_ms
FROM data
WHERE service = 'Billing'
GROUP BY 1
ORDER BY percent_503 DESC, hour_utc;

-- 3 · Which minutes in the busiest hour included errors?
SELECT MIN(recorded_at) AS first_503,
       MAX(recorded_at) AS last_503,
       COUNT(DISTINCT MINUTE(recorded_at)) AS affected_minutes,
       COUNT(*) AS errors_503
FROM data
WHERE service = 'Billing'
  AND http_status = 503
  AND HOUR(recorded_at) = 14;
