import { Context } from 'hono'

export async function loggingMiddleware(c: Context, next: () => Promise<void>) {
  const start = Date.now()
  const pathname = new URL(c.req.url).pathname
  console.log(`${c.req.method} ${pathname}`)
  await next()
  const ms = Date.now() - start
  console.log(`${c.req.method} ${pathname} -> ${c.res.status} ${ms}ms`)
}
