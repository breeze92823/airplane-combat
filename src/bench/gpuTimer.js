// How long the graphics chip works on a frame. Many phones do not offer this: then `ok` is false.
export function createGpuTimer(gl) {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  const waiting = [] // { query, tag }, oldest first
  const spare = []
  let open = null
  return {
    ok: !!ext,
    begin(tag) {
      if (!ext || waiting.length > 8) return
      open = { query: spare.pop() ?? gl.createQuery(), tag }
      gl.beginQuery(ext.TIME_ELAPSED_EXT, open.query)
    },
    end() {
      if (!open) return
      gl.endQuery(ext.TIME_ELAPSED_EXT)
      waiting.push(open)
      open = null
    },
    // Hands every finished measurement to fn(ms, tag).
    read(fn) {
      if (!ext) return
      const broken = gl.getParameter(ext.GPU_DISJOINT_EXT)
      while (waiting.length && gl.getQueryParameter(waiting[0].query, gl.QUERY_RESULT_AVAILABLE)) {
        const { query, tag } = waiting.shift()
        if (!broken) fn(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6, tag)
        spare.push(query)
      }
    },
  }
}
