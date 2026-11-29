import { Request, Response, NextFunction } from 'express';
import { orm } from '../shared/database/orm.js';
import { Categoria } from '../categoria/categoria.entity.js';
import { responderError } from '../shared/errores.js';

const em = orm.em;

export async function validarProductoInput(req: Request, res: Response, next: NextFunction) {
  const input = res.locals.productoInput;
  if (input === undefined) {
    return res.status(500).json({ message: 'Error de configuración' });
  }
  const errores: string[] = [];
  const esActualizacion = req.method === 'PUT' || req.method === 'PATCH';

  // Validar nombre
  // Debe ser texto y no estar vacío
  if (!esActualizacion || input.nombre !== undefined) {
    if (!input.nombre || typeof input.nombre !== 'string' || input.nombre.trim().length === 0) {
      errores.push('El nombre del producto es obligatorio y debe ser texto.');
    }
  }

  // Validar precio
  // Debe ser un número mayor a 0
  if (!esActualizacion || input.precio !== undefined) {
    const precio = Number(input.precio);
    if (isNaN(precio) || precio <= 0) {
      errores.push('El precio debe ser un número mayor a 0.');
    }
  }

  // Validar categoría
  // Debe ser un ID válido de categoría existente
  let categoriaId: string | undefined;
    if (!esActualizacion || input.categoria !== undefined) {
      categoriaId = typeof input.categoria === 'object' ? input.categoria?.id : input.categoria;
      if (!categoriaId || typeof categoriaId !== 'string' || categoriaId.trim().length === 0) {
        errores.push('Debe especificar un ID de categoría válido.');
      }
    }

  if (errores.length > 0) {
    return res.status(400).json({ message: 'Datos de producto inválidos.', errores});
  }

  // Confirmar existencia real de la categoría en DB
  try {
    if (categoriaId) {
      const categoriaExiste = await em.findOne(Categoria, { id: categoriaId });
      if (!categoriaExiste) {
        return res.status(404).json({ message: 'La categoría especificada no existe.' });
      }
    }
  } catch (error: unknown) {
    return responderError(res, error, { mensaje: 'Error al verificar categoría' });
  }

  next();
}