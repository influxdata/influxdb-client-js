#!/usr/bin/env node
import {InfluxDB, flux} from '@influxdata/influxdb-client'
import {url, token, org, bucket} from './env.mjs'

const queryApi = new InfluxDB({url, token}).getQueryApi(org)

// Use the temperature points from write.mjs for both calculations.
const query = flux`temperatures = from(bucket: ${bucket})
  |> range(start: -1d)
  |> filter(fn: (r) => r._measurement == "temperature" and r._field == "value")

temperatures |> min() |> yield(name: "minimum")
temperatures |> max() |> yield(name: "maximum")`

// The result column identifies the yield that produced each row.
for await (const {values, tableMeta} of queryApi.iterateRows(query)) {
  const row = tableMeta.toObject(values)
  console.log(`${row.result} for ${row.location}: ${row._value}`)
}
