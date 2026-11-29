import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const em = vi.hoisted(() => ({
  fork: vi.fn(),
  findOne: vi.fn(),
  create: vi.fn(),
  flush: vi.fn(),
}))
const bcryptMock = vi.hoisted(() => ({
  hash: vi.fn(),
}))

vi.mock('../shared/database/orm.js', () => ({ orm: { em } }))
vi.mock('bcrypt', () => ({ default: bcryptMock }))

import { orm } from '../shared/database/orm.js'
import { Categoria } from '../categoria/categoria.entity.js'
import { MetodoPago } from '../metodo-pago/metodo-pago.entity.js'
import { Usuario } from '../usuario/usuario.entity.js'
import { seedInitialData } from '../shared/database/seed.js'

const entornoOriginal = process.env.NODE_ENV
const adminEmailOriginal = process.env.ADMIN_EMAIL
const adminPasswordOriginal = process.env.ADMIN_PASSWORD

describe('seedInitialData', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    em.fork.mockReturnValue(em)
    em.findOne.mockResolvedValue(null)
    bcryptMock.hash.mockResolvedValue('hash-seguro')
    process.env.NODE_ENV = 'development'
    process.env.ADMIN_EMAIL = 'admin@ejemplo.com'
    process.env.ADMIN_PASSWORD = 'una-clave-configurada'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    if (entornoOriginal === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = entornoOriginal
    if (adminEmailOriginal === undefined) delete process.env.ADMIN_EMAIL
    else process.env.ADMIN_EMAIL = adminEmailOriginal
    if (adminPasswordOriginal === undefined) delete process.env.ADMIN_PASSWORD
    else process.env.ADMIN_PASSWORD = adminPasswordOriginal
  })

  it('usa las credenciales de entorno para crear el administrador y no crea usuarios de prueba', async () => {
    await seedInitialData()

    expect(orm.em.fork).toHaveBeenCalledOnce()
    expect(bcryptMock.hash).toHaveBeenCalledWith('una-clave-configurada', 10)
    expect(em.create).toHaveBeenCalledWith(Usuario, expect.objectContaining({
      email: 'admin@ejemplo.com',
      password: 'hash-seguro',
      esAdmin: true,
    }))
    expect(em.create.mock.calls.filter(([entidad]) => entidad === Usuario)).toHaveLength(1)
    expect(em.create).toHaveBeenCalledWith(Categoria, { nombre: 'bebidas' })
    expect(em.create).toHaveBeenCalledWith(MetodoPago, { nombre: 'efectivo', activo: true })
    expect(em.flush).toHaveBeenCalledOnce()
  })

  it('falla en producción antes de tocar la base si faltan credenciales del administrador', async () => {
    process.env.NODE_ENV = 'production'
    delete process.env.ADMIN_EMAIL
    delete process.env.ADMIN_PASSWORD

    await expect(seedInitialData()).rejects.toThrow(
      'ADMIN_EMAIL y ADMIN_PASSWORD son obligatorias en producción para ejecutar el seed.',
    )
    expect(orm.em.fork).not.toHaveBeenCalled()
  })

  it('omite al administrador en desarrollo cuando no se configuraron credenciales', async () => {
    delete process.env.ADMIN_EMAIL
    delete process.env.ADMIN_PASSWORD
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await seedInitialData()

    expect(em.create.mock.calls.filter(([entidad]) => entidad === Usuario)).toHaveLength(0)
    expect(consoleWarn).toHaveBeenCalledWith(
      'ADMIN_EMAIL y ADMIN_PASSWORD no configuradas; se omite la creación del administrador.',
    )
    expect(em.flush).toHaveBeenCalledOnce()
  })
})
