import { handleApiRequest } from './lib/api.js'
import { createGitMosaicService } from './lib/git-service.js'
import { createDshLlmTextGenerator } from './lib/llm.js'

export const name = 'dsh-git-mosaic'
export const inject = ['workspaceRegistry', 'connection']

/**
 * Host entry: exposes one authenticated local Fetch route through DSH
 * Connection. Repository paths and commands never come from the browser.
 */
export function apply(ctx) {
  const generateText = createDshLlmTextGenerator({
    getLlm: () => ctx.get?.('llm'),
    getDefaultModelSelection: () => ctx.get?.('agentDefaultModel')?.currentSelection(),
  })
  const service = createGitMosaicService({ workspaceRegistry: ctx.workspaceRegistry, generateText })
  ctx.effect(() =>
    ctx.connection.fetch.register({
      path: '/api/gitMosaic',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: (request) => handleApiRequest(request, service),
    }),
  )
}
