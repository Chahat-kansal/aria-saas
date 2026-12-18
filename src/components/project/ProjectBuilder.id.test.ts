import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

// LIVE-REPAIR-3 C2 — /api/project returns rows keyed `id` (projects.id) and PUT reads `id` from
// the body. The builder keyed on `_id`, which never exists, so PUT was unreachable and every save
// inserted a new project. These assertions pin the builder to the key the API actually uses.
const src = readFileSync(join(__dirname, 'ProjectBuilder.tsx'), 'utf8')
const route = readFileSync(join(__dirname, '../../app/api/project/route.ts'), 'utf8')

describe('ProjectBuilder saves against the id the API returns', () => {
  it('API PUT takes `id` from the body', () => {
    expect(route).toMatch(/const \{ id, name, description, files, framework \} = parsed\.data/)
  })
  it('builder chooses PUT when the project has an `id`', () => {
    expect(src).toContain("const method = project.id ? 'PUT' : 'POST';")
    expect(src).toContain('setProject({ ...project, id: data.id });')
  })
  it('builder never reads the non-existent `_id` key', () => {
    expect(src).not.toMatch(/\._id\b|\b_id\?:/)
  })
})
