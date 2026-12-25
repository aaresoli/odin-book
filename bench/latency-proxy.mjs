#!/usr/bin/env node
/**
 * Tiny TCP proxy that adds a fixed one-way delay to every chunk in both directions, so a
 * localhost Postgres/Redis behaves like one a datacenter hop away (RTT = 2 × delay).
 * Order is preserved because every chunk waits the same amount of time.
 *
 *   node bench/latency-proxy.mjs <listenPort> <targetHost:targetPort> <oneWayDelayMs>
 */
import net from "node:net";

const [listenPort, target, delayArg] = process.argv.slice(2);
const [targetHost, targetPort] = target.split(":");
const delay = Number(delayArg ?? 0);

const pipeDelayed = (from, to) => {
  from.on("data", (chunk) => {
    if (delay <= 0) to.write(chunk);
    else setTimeout(() => to.write(chunk), delay);
  });
  from.on("end", () => setTimeout(() => to.end(), delay));
  from.on("error", () => to.destroy());
};

net
  .createServer((client) => {
    client.setNoDelay(true);
    const upstream = net.connect(Number(targetPort), targetHost);
    upstream.setNoDelay(true);
    pipeDelayed(client, upstream);
    pipeDelayed(upstream, client);
    client.on("close", () => upstream.destroy());
    upstream.on("close", () => client.destroy());
  })
  .listen(Number(listenPort), "127.0.0.1", () => {
    console.log(`latency-proxy :${listenPort} -> ${target} (+${delay}ms each way)`);
  });
