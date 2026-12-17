// Cloudflare Pages can return an entire static asset for a Range request.
// Expose only the two files in the build manifest and never contact the ledger.
export async function mediaResponse(request, assets, files) {
  const url = new URL(request.url)
  const entry = Object.hasOwn(files, url.pathname) && files[url.pathname]
  if (!entry) return new Response(null, {status: 404})
  if (!['GET', 'HEAD'].includes(request.method)) {
    return new Response(null, {status: 405, headers: {Allow: 'GET, HEAD'}})
  }
  const {size, digest} = entry
  if (!Number.isSafeInteger(size) || size < 1 || size > 8 * 1024 * 1024 ||
      !/^[a-f0-9]{64}$/.test(digest)) return new Response(null, {status: 503})
  const tag = '"' + digest + '"'
  const headers = new Headers({
    'Content-Type': 'video/mp4', 'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=3600, no-transform',
    'Referrer-Policy': 'no-referrer', 'ETag': tag
  })
  if (request.headers.get('If-None-Match') === tag) return new Response(null, {status:304, headers})
  headers.set('Content-Length', String(size))
  if (request.method === 'HEAD') return new Response(null, {headers})
  const condition = request.headers.get('If-Range')
  const raw = request.headers.get('Range') || ''
  // Ignore unsupported units and multipart ranges. A stale validator also
  // requires a complete representation to avoid mixing two releases.
  const range = (!condition || condition === tag) &&
    /^bytes=(\d{0,15})-(\d{0,15})$/i.exec(raw.trim())
  let start = 0, end = size - 1
  if (range) {
    start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
    if (range[1] && range[2]) end = Math.min(end, Number(range[2]))
    if (start > end || start >= size) {
      headers.set('Content-Range', 'bytes */' + size)
      headers.set('Content-Length', '0')
      return new Response(null, {status:416, headers})
    }
    headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
    headers.set('Content-Length', String(end - start + 1))
  }
  const source = await assets.fetch(url.origin + url.pathname)
  if (source.status !== 200 || !source.body ||
      (source.headers.has('Content-Length') && Number(source.headers.get('Content-Length')) !== size)) {
    await source.body?.cancel()
    return new Response(null, {status:503})
  }
  const status = range ? 206 : 200
  if (start === 0 && end === size - 1) return new Response(source.body, {status, headers})
  // Read only as far as the last requested byte. A small metadata probe
  // should never allocate a buffer for the whole video.
  const reader = source.body.getReader()
  const bytes = new Uint8Array(end - start + 1)
  let offset = 0
  try {
    while (offset <= end) {
      const {value, done} = await reader.read()
      if (done) return new Response(null, {status:503})
      const from = Math.max(start, offset)
      const until = Math.min(end + 1, offset + value.length)
      if (until > from) bytes.set(value.subarray(from - offset, until - offset), from - start)
      offset += value.length
    }
  } finally {
    await reader.cancel()
  }
  return new Response(bytes, {status, headers})
}
