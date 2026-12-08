
const API_BASE = "https://v3.football.api-sports.io";

const ALLOWED_ENDPOINTS = new Set([
  "fixtures",
  "leagues",
  "standings",
  "teams",
  "players",
  "players/topscorers",
  "players/topassists",
  "fixtures/events",
  "fixtures/lineups",
  "fixtures/statistics",
  "fixtures/headtohead",
  "predictions",
  "teams/statistics",
  "countries"
]);

const CACHE_SECONDS = 300;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    }
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type"
        }
      });
    }

    if (url.pathname === "/api/health") {
      return json({
        status: "online",
        apiKeyConfigured: Boolean(env.APIFOOTBALL_KEY)
      });
    }

    if (url.pathname.startsWith("/api/")) {
      if (!env.APIFOOTBALL_KEY) {
        return json({
          error: "مفتاح API غير مضبوط في Cloudflare"
        }, 500);
      }

      const endpoint = url.pathname.slice(5);

      if (!ALLOWED_ENDPOINTS.has(endpoint)) {
        return json({
          error: "هذا الطلب غير مسموح"
        }, 400);
      }

      const params = new URLSearchParams(url.search);

      // إزالة معاملات التتبع التي يضيفها المتصفح
      for (const key of [...params.keys()]) {
        if (key.toLowerCase().startsWith("utm_")) {
          params.delete(key);
        }
      }

      params.sort();

      const apiUrl =
        `${API_BASE}/${endpoint}?${params.toString()}`;

      const cacheKey = new Request(apiUrl, {
        method: "GET"
      });

      const cache = caches.default;

      try {
        const cached = await cache.match(cacheKey);

        if (cached) {
          const response = new Response(cached.body, cached);
          response.headers.set(
            "Access-Control-Allow-Origin",
            "*"
          );
          response.headers.set("X-Data-Source", "cache");
          return response;
        }

        const apiResponse = await fetch(apiUrl, {
          headers: {
            "x-apisports-key": env.APIFOOTBALL_KEY
          }
        });

        const body = await apiResponse.text();

        if (!apiResponse.ok) {
          return json({
            error: "تعذر جلب البيانات من مزود المباريات",
            status: apiResponse.status,
            details: body.slice(0, 500)
          }, apiResponse.status);
        }

        let data;

        try {
          data = JSON.parse(body);
        } catch {
          return json({
            error: "استجابة غير صالحة من مزود البيانات"
          }, 502);
        }

        if (
          data.errors &&
          Object.keys(data.errors).length > 0
        ) {
          return json({
            error: "مزود البيانات أرجع خطأ",
            details: data.errors
          }, 502);
        }

        const response = json(data);
        const cacheResponse = new Response(
          response.body,
          response
        );

        cacheResponse.headers.set(
          "Cache-Control",
          `public, max-age=${CACHE_SECONDS}`
        );

        ctx.waitUntil(
          cache.put(cacheKey, cacheResponse.clone())
        );

        return response;

      } catch (error) {
        return json({
          error: "حدث خطأ أثناء الاتصال",
          details: String(error.message || error)
        }, 500);
      }
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return json({
      error: "ملفات واجهة التطبيق غير مربوطة بعد"
    }, 500);
  }
};
