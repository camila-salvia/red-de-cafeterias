import express from 'express';
import categoriaRoutes from './categoria/categoria.routes.js';
import productoRoutes from './producto/producto.routes.js';
import usuarioRoutes from './usuario/usuario.routes.js';
import comentarioRoutes from './comentario/comentario.routes.js';
import metodoPagoRoutes from './metodo-pago/metodo-pago.routes.js';
import detallePedidoRoutes from './detalle-pedido/detalle-pedido.routes.js';
import pedidoRoutes from './pedido/pedido.routes.js';
import pagoRoutes from './pago/pago.routes.js';
import 'reflect-metadata';
import { orm, syncSchema, esProduccion } from './shared/database/orm.js';
import { seedInitialData } from './shared/database/seed.js';
import { RequestContext } from '@mikro-orm/core';
import cors from 'cors';
import { servirImagenProducto } from './producto/producto.imagen.js';
import { manejadorErrores } from './shared/errores.js';

const app = express();

// En producción, configurar CORS_ORIGINS con los dominios del frontend separados por comas.
const origenesPermitidos = (process.env.CORS_ORIGINS ?? (esProduccion ? '' : 'http://localhost:4200'))
  .split(',')
  .map(origen => origen.trim().replace(/\/+$/, ''))
  .filter(Boolean);

if (esProduccion && origenesPermitidos.length === 0) {
  console.warn('CORS_ORIGINS no está definida: el navegador bloqueará las llamadas desde el frontend.');
}

// Middleware para JSON
app.use(express.json());
app.use(cors({
  origin: origenesPermitidos,
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  maxAge: 600,
}));


app.use((req, res, next)=>{
  RequestContext.create(orm.em, next)
}
)

app.get('/uploads/productos/:nombre', servirImagenProducto);

// Rutas 
app.use('/api/categoria', categoriaRoutes);
app.use('/api/producto', productoRoutes);
app.use('/api/usuario', usuarioRoutes);
app.use('/api/comentario', comentarioRoutes);
app.use('/api/metodo-pago', metodoPagoRoutes);
app.use('/api/detalle-pedido', detallePedidoRoutes);
app.use('/api/pedido', pedidoRoutes);
app.use('/api/pago', pagoRoutes);

// Health / root
app.get('/', (req, res) => {
  res.json({ message: 'Hello' });
});

// Manejo de errores: siempre después de todas las rutas, y antes de app.listen
app.use(manejadorErrores);  

if (esProduccion) {
  console.log('Producción: el esquema no se sincroniza al iniciar (usar npm run schema:sync).')
} else {
  await syncSchema()
}

if (!esProduccion) {
  // En producción, ejecutar `npm run seed` explícitamente después de sincronizar el esquema.
  await seedInitialData()
} else {
  console.log('Producción: los datos iniciales no se cargan al iniciar (usar npm run seed si se requiere).')
}

app.listen(3000, () => {
  console.log('Server is running on http://localhost:3000');
});