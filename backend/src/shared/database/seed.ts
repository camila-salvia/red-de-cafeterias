import bcrypt from 'bcrypt'
import { orm } from './orm.js'
import { Categoria } from '../../categoria/categoria.entity.js'
import { MetodoPago } from '../../metodo-pago/metodo-pago.entity.js'
import { Usuario } from '../../usuario/usuario.entity.js'

const CATEGORIAS = ['bebidas', 'comidas']
const METODOS_PAGO = ['efectivo', 'transferencia', 'tarjeta']

const ADMIN = {
  nombre: 'Admin',
  apellido: 'Cafeteria',
  telefono: 1100000000,
  direccion: 'Sucursal central',
}

// Crea los datos iniciales solo si no existen. No borra ni modifica datos existentes,
export async function seedInitialData() {
  const adminEmail = process.env.ADMIN_EMAIL?.trim()
  const adminPassword = process.env.ADMIN_PASSWORD
  const tieneCredencialesAdmin = Boolean(adminEmail && adminPassword?.trim())

  if (!tieneCredencialesAdmin && process.env.NODE_ENV === 'production') {
    throw new Error('ADMIN_EMAIL y ADMIN_PASSWORD son obligatorias en producción para ejecutar el seed.')
  }

  const em = orm.em.fork()

  for (const nombre of CATEGORIAS) {
    const existe = await em.findOne(Categoria, { nombre })
    if (!existe) em.create(Categoria, { nombre })
  }

  for (const nombre of METODOS_PAGO) {
    const existe = await em.findOne(MetodoPago, { nombre })
    if (!existe) em.create(MetodoPago, { nombre, activo: true })
  }

  if (adminEmail && adminPassword?.trim()) {
    const adminExiste = await em.findOne(Usuario, { email: adminEmail })
    if (!adminExiste) {
      em.create(Usuario, {
        ...ADMIN,
        email: adminEmail,
        password: await bcrypt.hash(adminPassword, 10),
        esAdmin: true,
      })
    }
  } else {
    console.warn('ADMIN_EMAIL y ADMIN_PASSWORD no configuradas; se omite la creación del administrador.')
  }

  await em.flush()
}