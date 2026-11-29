import { Request, Response, NextFunction } from 'express'
import { Producto } from './producto.entity.js'
import { Categoria } from '../categoria/categoria.entity.js'
import { orm } from '../shared/database/orm.js'
import { ImagenProducto } from './imagen-producto.entity.js'
import { responderError } from '../shared/errores.js'

const em = orm.em

function sanitizeProductoInput( 
    req: Request, 
    res: Response, 
    next: NextFunction
) {
    res.locals.productoInput = {
        nombre: req.body.nombre,
        descripcion: req.body.descripcion,
        precio: req.body.precio,
        categoria: req.body.categoria,
        imagen: req.file ? `/uploads/productos/${req.file.filename}` : undefined
    }

    Object.keys(res.locals.productoInput).forEach(key => {
        if (res.locals.productoInput[key] === undefined) {
            delete res.locals.productoInput[key]
        }
    })

    next();
}

function nombreDeImagen(imagen?: string | null) {
  const prefijo = '/uploads/productos/'
  if (!imagen?.startsWith(prefijo)) return undefined

  const nombre = imagen.slice(prefijo.length)
  if (!nombre || nombre.includes('/') || nombre.includes('\\')) return undefined

  return nombre
}

// obtener todas los productos
async function findAll(req: Request, res: Response) {
  try {
    const { categoria } = req.query

    // devolvemos todos
    if (!categoria || categoria === 'TODO') {
      const productos = await em.find(Producto, { activo: true }, { populate: ['categoria'] })
      return res.status(200).json({ message: 'Todos los productos', data: productos })
    }

    // buscamos las categorías que coincidan con el texto
    const cats = await em.find(Categoria, {
      nombre: { $like: `%${String(categoria).toLowerCase()}%` }
    })

    if (cats.length === 0) {
      return res.status(200).json({ message: 'Sin productos para esa categoría', data: [] })
    }

    // traemos los productos asociados a esas categorías encontradas
    const productos = await em.find(
      Producto,
      { categoria: { $in: cats }, activo: true },
      { populate: ['categoria'] }
    )

    return res.status(200).json({ message: 'Productos filtrados', data: productos })
  } catch (error: unknown) {
    return responderError(res, error, { mensaje: 'Error al obtener productos' })
  }
}

// obtener todos los productos para administradores (activos e inactivos)
async function findAllAdmin(req: Request, res: Response) {
  try {
    const productos = await em.find(     // Sin el filtro de activo
      Producto, 
      {}, 
      { populate: ['categoria'] }
    )
    return res.status(200).json({ 
      message: 'Listado completo de productos (admin)', 
      data: productos 
    })
  } catch (error: unknown) {
    return responderError(res, error, { mensaje: 'Error al obtener productos' })
  }
}

// crear nuevo producto
async function add(req: Request, res: Response) {

  try {
    const input = res.locals.productoInput;
    if (input === undefined) {
      return responderError(res, new Error('No se ejecutó sanitizeProductoInput'), {
        mensaje: 'Error al crear producto',
      });
    }
    if (!input.categoria) {
      return res.status(400).json({ message: 'La categoría es obligatoria' });
    }
    // Extrae el ID sin importar si envían "uuid" o { id: "uuid" }
    const categoriaId = typeof input.categoria === 'object' ? input.categoria.id : input.categoria;
    if (!categoriaId) {
      return res.status(400).json({ message: 'El ID de la categoría es inválido o no fue proporcionado' });
    }
       if (req.file) {
      
      em.create(ImagenProducto, { nombre: req.file.filename, tipo: req.file.mimetype, datos: req.file.buffer })
    }
    const producto = em.create(Producto, {
      ...input,
      categoria: em.getReference(Categoria, categoriaId)
    });
    await em.flush();
    return res.status(201).json({ message: 'Producto creado exitosamente', data: producto });
  } catch (error: unknown) {
    return responderError(res, error, { mensaje: 'Error al crear producto' });
  }
}


// obtener producto por id
 async function findOne(req: Request, res: Response) {
  try {
    const id = req.params.id as string
    const producto = await em.findOneOrFail(
        Producto, 
        { id, activo: true},
        { populate: ['categoria']}
    )
    return res.status(200).json({ message: 'Producto encontrado', data: producto })
  } catch (error: unknown) {
    return responderError(res, error, { mensaje: 'Error al obtener producto', noEncontrado: 'Producto no encontrado' })
  }
}

// actualizar producto
async function update(req: Request, res: Response) {
  try {
      const input = res.locals.productoInput;
      if (input === undefined) {
        return responderError(res, new Error('No se ejecutó sanitizeProductoInput'), {
          mensaje: 'Error al actualizar producto',
        });
      }
      const id = req.params.id as string;
      const producto = await em.findOneOrFail(Producto, { id });
      const imagenAnterior = producto.imagen;

      if (input.categoria) {
        const categoriaId = typeof input.categoria === 'object' ? input.categoria.id : input.categoria;
        input.categoria = em.getReference(Categoria, categoriaId);
      }

            if (req.file) {
        // Primero se busca la imagen anterior, para marcarla como borrada en el mismo flush
        const nombreAnterior = nombreDeImagen(imagenAnterior)
        const anterior = nombreAnterior
          ? await em.findOne(ImagenProducto, { nombre: nombreAnterior })
          : null
        em.create(ImagenProducto, { nombre: req.file.filename, tipo: req.file.mimetype, datos: req.file.buffer })
        if (anterior) em.remove(anterior)
      }

      em.assign(producto, input);
      await em.flush();
      return res.status(200).json({ message: 'Producto actualizado', data: producto });
  } catch (error: unknown) {
    return responderError(res, error, { mensaje: 'Error al actualizar producto', noEncontrado: 'Producto no encontrado' });
  }
}

// eliminar producto
async function remove(req: Request, res: Response) {
  try {
    const id = req.params.id as string
    const producto = await em.findOneOrFail(Producto, { id })
    producto.activo = false
    await em.flush()
    return res.status(200).send({ message: 'Producto eliminado' })
  } catch (error: unknown) {
    return responderError(res, error, { mensaje: 'Error al eliminar producto', noEncontrado: 'Producto no encontrado' });
  }
}

// cambiar el estado activo/inactivo de un producto
async function cambiarEstadoProducto(req: Request, res: Response) {
  try {
    const id = req.params.id as string
    const producto = await em.findOneOrFail(Producto, { id }, { populate: ['categoria'] })
    producto.activo = !producto.activo
    await em.flush()
    const estadoTexto = producto.activo ? 'activado' : 'desactivado'
    return res.status(200).json({ 
      message: `Producto ${estadoTexto} correctamente`, 
      data: producto 
    })
  } catch (error: unknown) {
    return responderError(res, error, { mensaje: 'Error al cambiar el estado del producto', noEncontrado: 'Producto no encontrado' });
  }
}

export {sanitizeProductoInput, findAll, add, findOne, update, remove, findAllAdmin, cambiarEstadoProducto}