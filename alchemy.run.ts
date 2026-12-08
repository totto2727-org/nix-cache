import { localState, Stack, Stage } from 'alchemy'
import * as Cloudflare from 'alchemy/Cloudflare'
import { Effect, Layer } from 'effect'

import workerLayer, { Worker } from './src/entry.workers.ts'
import { productionStage, stackName } from './src/worker-settings.ts'

const state = Layer.unwrap(
  Stage.pipe(Effect.map((stage) => (stage === productionStage ? Cloudflare.state() : localState()))),
)

export default Stack(
  stackName,
  { providers: Cloudflare.providers(), state },
  Effect.gen(function* () {
    // oxlint-disable-next-line rules/no-effect-provide -- The Alchemy stack entry is the deployment composition root.
    const worker = yield* Worker.pipe(Effect.provide(workerLayer))
    return { url: worker.url }
  }),
)
