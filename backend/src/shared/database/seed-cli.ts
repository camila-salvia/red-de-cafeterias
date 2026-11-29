import 'reflect-metadata'
import { orm } from './orm.js'
import { seedInitialData } from './seed.js'

try {
  await seedInitialData()
  console.log('Datos iniciales cargados.')
} finally {
  await orm.close()
}
