# Vendored libraries

## tanstack-query-core.min.js

[TanStack Query](https://tanstack.com/query) core, version 5.108.7 (MIT, see `tanstack-query-core.LICENSE`).
It is the one data layer for Studio, Insights (through `studio/data.js`) and the phone form (`s/app.js`).

It is copied here so the site never loads code from another site at run time. Rebuild:

```bash
npm pack @tanstack/query-core@5.108.7
```

Check the tarball's integrity against `npm view @tanstack/query-core@5.108.7 dist.integrity`
(sha512-xtKF9iDnfshAv9PCytGLAjt7CmZASPhDLa+7CacrrvvAo4ZEMyIlYxM0hcXHsWjoMzbLuPlqcgungQibpaDsyA==),
unpack it, and bundle from an entry file containing:

```js
export { QueryClient, QueryObserver, MutationObserver, onlineManager, focusManager, dehydrate, hydrate } from "./package/build/modern/index.js";
```

```bash
npx esbuild@0.25.0 entry.js --bundle --minify --format=iife --global-name=TanStackQueryCore --target=es2017 --legal-comments=none --outfile=out.js
```

`es2017` turns the library's private class fields into code older Android phones can run. Keep the
licence header at the top of the file.
