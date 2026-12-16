import { handleApiRequest } from './lib/api.js'
import { createGitMosaicService } from './lib/git-service.js'
import { createDshLlmTextGenerator, describeDshDefaultGeneration, describeDshGenerationCatalog } from './lib/llm.js'

export const name = 'dsh-git-mosaic'
export const inject = ['workspaceRegistry', 'connection']

/**
 * Host entry: exposes one authenticated local Fetch route through DSH
 * Connection. Repository paths and commands never come from the browser.
 */
export function apply(ctx) {
  const getLlm = () => ctx.get?.('llm')
  const getDefaultModelSelection = () => ctx.get?.('agentDefaultModel')?.currentSelection()
  const getModelController = () => ctx.get?.('modelController')
  const reportGenerationDiagnostic = (diagnostic) => {
    const line = '[git-mosaic] generation ' + JSON.stringify(diagnostic)
    try {
      if (typeof ctx.logger?.warn === 'function') {
        ctx.logger.warn(line)
        return
      }
    } catch {
      // Logging must never affect generation.
    }
    try {
      console.warn(line)
    } catch {
      // Logging must never affect generation.
    }
  }
  const generateText = createDshLlmTextGenerator({
    getLlm,
    getDefaultModelSelection,
    reportDiagnostic: reportGenerationDiagnostic,
  })
  const describeGeneration = () => describeDshDefaultGeneration({ getLlm, getDefaultModelSelection })
  const describeGenerationCatalog = () => describeDshGenerationCatalog({ getLlm, getModelController, getDefaultModelSelection })
  const service = createGitMosaicService({ workspaceRegistry: ctx.workspaceRegistry, generateText, describeGeneration, describeGenerationCatalog })
  ctx.effect(() =>
    ctx.connection.fetch.register({
      path: '/api/gitMosaic',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: (request) => handleApiRequest(request, service),
    }),
  )
}
