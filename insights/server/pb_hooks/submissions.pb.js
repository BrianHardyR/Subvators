/// <reference path="../pb_data/types.d.ts" />
// Store locations only to about 100 m, so a dot on the map never points at one household.
onRecordCreateRequest((e) => {
  for (const key of ["lat", "lng"]) {
    const v = e.record.getFloat(key)
    if (v) e.record.set(key, Math.round(v * 1000) / 1000)
  }
  e.next()
}, "submissions")
