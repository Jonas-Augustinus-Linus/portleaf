// Only called after the user chooses to create a smaller, local copy.
const limit = 256 * 1024

export async function fit(file) {
  const image = /^image\/(jpeg|png|webp|gif|avif)$/.test(file.type)
  if (!image && !/^video\/(mp4|webm|quicktime)$/.test(file.type)) throw new Error('Unsupported media')
  const blob = image ? await photo(file) : await clip(file)
  if (!blob.size || blob.size > limit) throw new Error('Could not fit this file')
  const ext = image ? '.webp' : '.webm'
  const base = file.name.replace(/\.[^.]*$/, '').replace(/[^\p{L}\p{M}\p{N} ._()-]/gu, '_').trim()
  const name = base && new TextEncoder().encode(base).length <= 123 ? base : 'Portleaf'
  return new File([blob], name + ext, { type: image ? 'image/webp' : 'video/webm' })
}

function surface(width, height, edge, unit = 1) {
  const scale = Math.min(1, edge / Math.max(width, height))
  const dimension = n => Math.max(1, Math.round(n * scale / unit)) * unit
  const canvas = document.createElement('canvas')
  canvas.width = dimension(width)
  canvas.height = dimension(height)
  return canvas
}

async function photo(file) {
  const bitmap = await createImageBitmap(file)
  try {
    for (const [edge, quality] of [[1600, .84], [1280, .76], [1024, .68], [800, .62], [600, .56], [420, .52], [256, .5]]) {
      const canvas = surface(bitmap.width, bitmap.height, edge)
      const context = canvas.getContext('2d')
      context.imageSmoothingQuality = 'high'
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', quality))
      if (blob?.type !== 'image/webp') throw new Error('WebP unavailable')
      if (blob.size <= limit) return blob
    }
    throw new Error('Could not fit this image')
  } finally {
    bitmap.close()
  }
}

async function clip(file) {
  const mimeType = ['video/webm;codecs=vp8', 'video/webm;codecs=vp9']
    .find(type => globalThis.MediaRecorder?.isTypeSupported(type))
  if (!mimeType || !HTMLCanvasElement.prototype.captureStream) throw new Error('WebM unavailable')
  const url = URL.createObjectURL(file)
  try {
    const result = await record(url, mimeType, 576, 350000)
    // MediaRecorder may exceed the target bitrate on complex footage.
    return result.size <= limit ? result : await record(url, mimeType, 320, 180000)
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function record(url, mimeType, edge, videoBitsPerSecond) {
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  let timer, deadline, frames, stream, recorder
  try {
    await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Video timed out')), 12000)
      video.onerror = () => reject(video.error)
      video.onloadeddata = resolve
      video.src = url
    })
    clearTimeout(timer)
    if (!video.videoWidth || !video.videoHeight) throw new Error('Video track unavailable')
    const canvas = surface(video.videoWidth, video.videoHeight, edge, 2)
    const context = canvas.getContext('2d', { alpha: false })
    const draw = () => context.drawImage(video, 0, 0, canvas.width, canvas.height)
    // Capturing only the canvas excludes every audio track from the source.
    stream = canvas.captureStream(20)
    recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond })
    const chunks = []
    return await new Promise((resolve, reject) => {
      const stop = () => {
        video.pause()
        clearInterval(frames)
        if (recorder.state === 'recording') recorder.stop()
      }
      timer = setTimeout(() => reject(new Error('Recorder timed out')), 8000)
      video.onerror = () => reject(video.error)
      recorder.onerror = event => reject(event.error)
      recorder.ondataavailable = event => chunks.push(event.data)
      recorder.onstop = () => resolve(new Blob(chunks, { type: 'video/webm' }))
      video.onended = stop
      recorder.start()
      draw()
      frames = setInterval(() => video.currentTime >= 4 ? stop() : draw(), 50)
      deadline = setTimeout(stop, 3950)
      video.play().catch(reject)
    })
  } finally {
    clearTimeout(timer)
    clearTimeout(deadline)
    clearInterval(frames)
    if (recorder?.state === 'recording') recorder.stop()
    stream?.getTracks().forEach(track => track.stop())
    video.pause()
    video.removeAttribute('src')
    video.load()
  }
}
