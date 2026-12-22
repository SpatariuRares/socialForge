// Port of ReelForge 0.16.0 tests/test_news_recap_page_type.py: the news-recap Page Type through
// the preset seam: `init --page-type news-recap` writes its formats and post type, `info --json`
// gives its resolved preset, and a brand pack `[preset]` overrides it. Left out: the `init --help`
// listing (forge-project's init prints its own help), the model of a post without `format`
// (models.py) and the example post checked and filled (other ReelForge commands).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { Project, readToml } from './helpers-a.ts'

// The news-recap preset, as the ticket gives it: the reel first, then the carousel.
const NEWS_RECAP = {
  model: 'news-recap',
  post_type: 'news-recap',
  formats: ['reel', 'carousel'],
  metric: 'follows',
}

describe('NewsRecapPresetTest', () => {
  const project = Project.each()

  beforeEach(async () => {
    const done = await project.reelforge(['init', '--language', 'en', '--name', 'X', '--page-type', 'news-recap'])
    expect(done.exit, done.stderr).toBe(0)
  })

  const preset = async (): Promise<Record<string, unknown>> => {
    const done = await project.reelforge(['info', '--json'])
    expect(done.exit, done.stderr).toBe(0)
    const page = JSON.parse(done.stdout).page
    expect(page.type).toBe('news-recap')
    return page.preset
  }

  it('test_init_writes_the_news_recap_formats_and_post_type', () => {
    const written = readToml(join(project.root, 'reelforge.toml'))
    expect(written.page.type).toBe('news-recap')
    expect(written.page.formats).toEqual(['reel', 'carousel'])
    expect(written.post_types).toEqual({ 'news-recap': { model: 'news-recap' } })
  })

  it('test_info_gives_the_news_recap_preset', async () => {
    const found = await preset()
    expect(Object.fromEntries(Object.keys(NEWS_RECAP).map((key) => [key, found[key]]))).toEqual(NEWS_RECAP)
    expect((found.critiques as string[]).length).toBeGreaterThan(0)
    expect((found.copy_rules as string[]).some((rule) => rule.includes('source'))).toBe(true)
    expect(found.description).toBeTruthy()
    expect(found.description).not.toContain('\n')
  })

  it('test_a_brand_pack_preset_override_changes_only_the_fields_it_names', async () => {
    const engine = await preset()
    const pack = join(project.root, 'brand/brand.toml')
    writeFileSync(pack, readFileSync(pack, 'utf8') + '\n[preset]\nmetric = "shares"\n')
    expect(await preset()).toEqual({ ...engine, metric: 'shares' })
  })
})
