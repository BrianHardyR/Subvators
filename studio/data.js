// One data layer for Studio and Insights, built on TanStack Query (vendor/tanstack-query-core.min.js).
// Everything read from the server goes through one cache. Any change sent to the server marks the
// cache out of date, so every screen that is showing data fetches it again. A screen can't keep
// showing "Draft" after a form was published, for example.
(function () {
  "use strict";
  var T = window.TanStackQueryCore;

  // Network trouble and server errors are retried; a refusal (sign in, not allowed, bad input) is not.
  function retry(count, err) { return count < 2 && (!err.status || err.status >= 500); }

  var client = new T.QueryClient({
    defaultOptions: {
      // Screens re-render when data changes, which would wipe anything half typed. So no refetching just
      // because the tab regained focus. Refetch after a change, on reconnect, or when a screen opens.
      queries: { staleTime: 30000, gcTime: 10 * 60000, retry: retry, refetchOnWindowFocus: false, refetchOnReconnect: true },
      mutations: { retry: false },
    },
  });
  client.mount();

  // A request to the site's API. Errors carry the server's message, status and any details it sent.
  // opts.anyStatus returns the body whatever the status (the health check answers 503 with details).
  function request(path, body, opts) {
    var init = body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), credentials: "same-origin" } : { credentials: "same-origin" };
    var go = fetch(path, init);
    return (window.SVBusy ? window.SVBusy.track(go) : go).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok && !(opts && opts.anyStatus)) throw Object.assign(new Error(data.error || "Something went wrong. Try again."), { status: res.status, data: data, warnings: data.warnings, errors: data.errors });
        return data;
      });
    });
  }

  function key(path) { return ["api", path]; }
  function options(path, opts) {
    opts = opts || {};
    var o = { queryKey: key(path), queryFn: function () { return request(path, null, opts); } };
    if (opts.fresh) o.staleTime = 0;
    if (opts.retry !== undefined) o.retry = opts.retry;
    return o;
  }

  // Read once (from the cache while it is fresh). opts.fresh always asks the server.
  function get(path, opts) { return client.fetchQuery(options(path, opts)); }

  // Keep a screen in step with the server: onData(data) runs on first load and whenever the data
  // changes; onState({loading, error}) tells the screen when to show placeholders or a problem.
  function watch(path, onData, onState, opts) {
    var obs = new T.QueryObserver(client, options(path, opts));
    var last;
    function tell(r) {
      if (onState) onState({ loading: r.isPending, error: r.data === undefined ? r.error : null, refreshing: r.isFetching });
      if (r.data !== undefined && r.data !== last) { last = r.data; onData(r.data); }
    }
    var stop = obs.subscribe(tell);
    tell(obs.getCurrentResult());
    return { stop: stop, refetch: function () { return obs.refetch(); } };
  }

  // Send a change. Afterwards every cached read is out of date, and the ones on screen refetch.
  // opts.invalidate: false for requests that change nothing stored (AI drafting, explanations).
  function send(path, body, opts) {
    var m = new T.MutationObserver(client, { mutationFn: function () { return request(path, body || {}); } });
    return m.mutate().then(function (result) {
      if (opts && opts.invalidate === false) return result;
      return client.invalidateQueries({ queryKey: ["api"] }).then(function () { return result; }, function () { return result; });
    });
  }

  function invalidate() { return client.invalidateQueries({ queryKey: ["api"] }); }
  function clear() { client.clear(); }

  window.SVData = { client: client, request: request, get: get, watch: watch, send: send, invalidate: invalidate, clear: clear };
})();
