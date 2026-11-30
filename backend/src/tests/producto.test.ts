import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Request, Response } from 'express';
import express from 'express';
import { once } from 'node:events';
import sharp from 'sharp';
import { NotFoundError } from '@mikro-orm/core';

// Mockear el ORM y las entidades antes de importarlas
const em = vi.hoisted(() => ({
  find: vi.fn(),
  findOne: vi.fn(),
  findOneOrFail: vi.fn(),
  getReference: vi.fn(),
  create: vi.fn(),
  assign: vi.fn(),
  flush: vi.fn(),
}));

const archivoSistema = vi.hoisted(() => ({
  writeFile: vi.fn(),
  unlink: vi.fn(),
}));

vi.mock('../shared/database/orm.js', () => ({ orm: { em } }));
vi.mock('../categoria/categoria.entity.js', () => ({ Categoria: class Categoria {} }));
vi.mock('../producto/producto.entity.js', () => ({ Producto: class Producto {} }));
vi.mock('../producto/imagen-producto.entity.js', () => ({ ImagenProducto: class ImagenProducto {} }));
vi.mock('node:fs/promises', () => archivoSistema);
// producto.upload.ts crea la carpeta de uploads al importarse: se evita en los tests
vi.mock('node:fs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:fs')>()),
  mkdirSync: vi.fn(),
}));

import { validarProductoInput } from '../producto/producto.validator.js';
import { detectarTipoImagen, procesarImagenProducto } from '../producto/producto.upload.js';
import { add, findAll, findAllAdmin, findOne, update, remove, cambiarEstadoProducto, sanitizeProductoInput } from '../producto/producto.controller.js';
import { Categoria } from '../categoria/categoria.entity.js';
import { Producto } from '../producto/producto.entity.js';
import { ImagenProducto } from '../producto/imagen-producto.entity.js'; 

// Helpers para simular Express (Response y Request)
function crearRes() {
  const locals: { productoInput?: Record<string, unknown> } = {};
  const res = { status: vi.fn(), json: vi.fn(), send: vi.fn(), locals };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  res.send.mockReturnValue(res);
  return res;
}

const comoRes = (res: ReturnType<typeof crearRes>) => res as unknown as Response;

function crearReq(
  body: Record<string, unknown>, 
  query: Record<string, unknown> = {},
  params: Record<string, unknown> = {}
) {
  return { body: { ...body }, query, params } as unknown as Request;
}

function prepararInputSanitizado(req: Request, res: ReturnType<typeof crearRes>) {
  sanitizeProductoInput(req, comoRes(res), vi.fn());
}

const productoValido = {
  nombre: 'Café Expresso',
  descripcion: 'Café negro fuerte',
  precio: 3500,
  categoria: 'bebidas',
};

const nodeEnvOriginal = process.env.NODE_ENV;

beforeEach(() => {
  vi.resetAllMocks();
  process.env.NODE_ENV = 'production';
  archivoSistema.writeFile.mockResolvedValue(undefined);
  archivoSistema.unlink.mockResolvedValue(undefined);
  em.getReference.mockImplementation((_entity: unknown, id: string) => ({ id }));
  // Evita ensuciar la salida con los console.error de los catch del controller
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  process.env.NODE_ENV = nodeEnvOriginal;
  vi.restoreAllMocks();
});

describe('Producto - Tests unitarios', () => {

  // Validación de input
  describe('Validación del input', () => {

    // Caso 1 - Categoria existente
    it('Acepta un producto válido cuando la categoría existe', async () => {
      const res = crearRes();
      const next = vi.fn();
      const req = crearReq(productoValido);

      em.findOne.mockResolvedValueOnce({ id: 'cat-1', nombre: 'Bebidas' });
      prepararInputSanitizado(req, res);

      await validarProductoInput(req, comoRes(res), next);

      expect(next).toHaveBeenCalledOnce();
      expect(res.status).not.toHaveBeenCalled();
    });

    // Caso 2 - Categoria inexistente. Debe retornar 404.
    it('Rechaza con 404 si la categoría especificada no existe', async () => {
      const res = crearRes();
      const next = vi.fn();
      const req = crearReq(productoValido);

      // la categoría no existe (retorna null)
      em.findOne.mockResolvedValueOnce(null);
      prepararInputSanitizado(req, res);

      await validarProductoInput(req, comoRes(res), next);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'La categoría especificada no existe.' })
      );
      expect(next).not.toHaveBeenCalled();
    });

    // Caso 3 - Precio inválido. Debe retornar 400.
    it.each([0, -500, 'abc', undefined, null])('Rechaza con 400 un precio inválido (%s)', async (precioInvalido) => {
      const res = crearRes();
      const next = vi.fn();
      const req = crearReq({ ...productoValido, precio: precioInvalido });
      prepararInputSanitizado(req, res);

      await validarProductoInput(req, comoRes(res), next);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'Datos de producto inválidos.',
          errores: expect.arrayContaining([expect.stringContaining('precio')]),
        })
      );
      expect(next).not.toHaveBeenCalled();
    });
  });

// Sanitización
  describe('Sanitización', () => {

    it('Sanitiza correctamente los campos permitidos del producto', () => {
      const req = {
        body: {
          ...productoValido,
          campoMalicioso: 'inyectado',
          sanitizedInput: { activo: false },
        },
      } as unknown as Request;
      const res = crearRes();
      const next = vi.fn();

      sanitizeProductoInput(req, comoRes(res), next);

      expect(res.locals.productoInput).toEqual({
        nombre: productoValido.nombre,
        descripcion: productoValido.descripcion,
        precio: productoValido.precio,
        categoria: productoValido.categoria,
      });
      expect(next).toHaveBeenCalledOnce();
    });

    // Caso donde el input tiene campos undefined. Debe eliminarlos.
    it('Elimina las claves undefined del input sanitizado', () => {
      const req = { body: { nombre: 'Solo nombre' } } as unknown as Request;
      const res = crearRes();
      const next = vi.fn();

      sanitizeProductoInput(req, comoRes(res), next);

      expect(res.locals.productoInput).toEqual({ nombre: 'Solo nombre' });
      expect(res.locals.productoInput).not.toHaveProperty('precio');
      expect(next).toHaveBeenCalledOnce();
    });

    it('agrega al producto la ruta de la imagen subida', () => {
      const req = {
        body: { ...productoValido },
        file: { filename: 'imagen-1.webp' },
      } as unknown as Request;
      const res = crearRes();
      const next = vi.fn();

      sanitizeProductoInput(req, comoRes(res), next);

      expect(res.locals.productoInput?.imagen).toBe('/uploads/productos/imagen-1.webp');
      expect(next).toHaveBeenCalledOnce();
    });
  });

// Creación
  describe('Creación de producto', () => {

    // Creación exitosa
    it('El controller persiste el producto y responde 201', async () => {
      const inputSanitized = { ...productoValido };
      const productoCreado = { id: 'prod-1', ...inputSanitized };

      em.create.mockReturnValue(productoCreado);
      em.flush.mockResolvedValue(undefined);

      const req = crearReq(inputSanitized);
      const res = crearRes();
      prepararInputSanitizado(req, res);

      await add(req, comoRes(res));

      // La categoría debe convertirse en referencia
      expect(em.getReference).toHaveBeenCalledWith(Categoria, 'bebidas');
      expect(em.create).toHaveBeenCalledWith(Producto, {
        ...inputSanitized,
        categoria: { id: 'bebidas' },
      });
      expect(em.flush).toHaveBeenCalledOnce();
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Producto creado exitosamente',
        data: productoCreado,
      });
    });

    // Caso donde la categoría se pasa como objeto { id }. Debe aceptar y convertirlo en referencia.
    it('Acepta la categoría como objeto { id }', async () => {
      const input = { ...productoValido, categoria: { id: 'cat-9' } };
      em.create.mockReturnValue({ id: 'prod-1', ...input });
      em.flush.mockResolvedValue(undefined);

      const req = crearReq(input);
      const res = crearRes();
      prepararInputSanitizado(req, res);

      await add(req, comoRes(res));

      expect(em.getReference).toHaveBeenCalledWith(Categoria, 'cat-9');
      expect(res.status).toHaveBeenCalledWith(201);
    });

        it('Guarda la imagen subida en la base y conserva su ruta en el producto', async () => {
      const archivo = { filename: 'imagen-1.webp', mimetype: 'image/webp', buffer: Buffer.from('imagen') };
      const input = { ...productoValido, imagen: '/uploads/productos/imagen-1.webp' };
      em.create.mockReturnValue({ id: 'prod-1', ...input });
      em.flush.mockResolvedValue(undefined);
      const req = {
        body: input,
        file: archivo,
      } as unknown as Request;
      const res = crearRes();
      prepararInputSanitizado(req, res);

      await add(req, comoRes(res));

      expect(em.create).toHaveBeenCalledWith(ImagenProducto, {
        nombre: 'imagen-1.webp',
        tipo: 'image/webp',
        datos: archivo.buffer,
      });
      expect(em.create).toHaveBeenCalledWith(Producto, {
        ...input,
        categoria: { id: productoValido.categoria },
      });
      expect(res.status).toHaveBeenCalledWith(201);
    });

  // Caso donde no se envía la categoría 
  it('Responde 400 si no se envía la categoría', async () => {
      const { categoria, ...sinCategoria } = productoValido;
      const req = crearReq(sinCategoria);
      const res = crearRes();
      prepararInputSanitizado(req, res);

      await add(req, comoRes(res));

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: 'La categoría es obligatoria' });
      expect(em.create).not.toHaveBeenCalled();
      expect(em.flush).not.toHaveBeenCalled();
    });

    // Caso donde la categoría se pasa como objeto vacío
    it('Responde 400 si la categoría es un objeto sin id', async () => {
      const input = { ...productoValido, categoria: {} };
      const req = crearReq(input);
      const res = crearRes();
      prepararInputSanitizado(req, res);

      await add(req, comoRes(res));

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({
        message: 'El ID de la categoría es inválido o no fue proporcionado',
      });
      expect(em.create).not.toHaveBeenCalled();
    });

    // Caso donde el flush falla (simulando un error de base de datos)
    it('Responde 500 si falla el flush', async () => {
      em.create.mockReturnValue({ id: 'prod-1', ...productoValido });
      em.flush.mockRejectedValueOnce(new Error('fallo de base de datos'));

      const req = crearReq({ ...productoValido });
      const res = crearRes();
      prepararInputSanitizado(req, res);

      await add(req, comoRes(res));

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          message: 'Error al crear producto',
        })
      );
    });

    it('Falla de forma controlada si no se ejecutó el sanitizador, aunque el body lo imite', async () => {
      const req = crearReq({
        ...productoValido,
        activo: false,
        sanitizedInput: { ...productoValido, activo: false },
      });
      const res = crearRes();

      await add(req, comoRes(res));

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ message: 'Error al crear producto' });
      expect(em.create).not.toHaveBeenCalled();
      expect(em.flush).not.toHaveBeenCalled();
    });
});

describe('Read - findAll', () => {
    it('Devuelve todos los productos activos si no se envía categoría', async () => {
      const productos = [{ id: 'prod-1' }, { id: 'prod-2' }];
      em.find.mockResolvedValueOnce(productos);
      const res = crearRes();

      await findAll(crearReq({}), comoRes(res));

      expect(em.find).toHaveBeenCalledOnce();
      expect(em.find).toHaveBeenCalledWith(
        Producto,
        { activo: true },
        { populate: ['categoria'] }
      );
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: 'Todos los productos', data: productos });
    });

    it("Devuelve todos los productos activos si la categoría es 'TODO'", async () => {
      const productos = [{ id: 'prod-1' }];
      em.find.mockResolvedValueOnce(productos);
      const res = crearRes();

      await findAll(crearReq({}, { categoria: 'TODO' }), comoRes(res));

      expect(em.find).toHaveBeenCalledOnce();
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: 'Todos los productos', data: productos });
    });

    it('Filtra correctamente los productos cuando se envía una categoría por query params', async () => {
      const req = crearReq({}, { categoria: 'Bebidas' });
      const res = crearRes();

      const categoriasEncontradas = [{ id: 'cat-1', nombre: 'Bebidas calientes' }];
      const productosFiltrados = [
        { id: 'prod-1', nombre: 'Café', categoria: categoriasEncontradas[0] },
      ];

      em.find
        .mockResolvedValueOnce(categoriasEncontradas) // 1ª llamada: busca categorías
        .mockResolvedValueOnce(productosFiltrados); // 2ª llamada: busca productos

      await findAll(req, comoRes(res));

      expect(em.find).toHaveBeenCalledTimes(2);
      // El texto se normaliza a minúsculas para el $like
      expect(em.find).toHaveBeenNthCalledWith(1, Categoria, {
        nombre: { $like: '%bebidas%' },
      });
      expect(em.find).toHaveBeenNthCalledWith(
        2,
        Producto,
        { categoria: { $in: categoriasEncontradas }, activo: true },
        { populate: ['categoria'] }
      );
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'Productos filtrados', data: productosFiltrados })
      );
    });

    it('Devuelve lista vacía si ninguna categoría coincide', async () => {
      em.find.mockResolvedValueOnce([]);
      const res = crearRes();

      await findAll(crearReq({}, { categoria: 'inexistente' }), comoRes(res));

      expect(em.find).toHaveBeenCalledOnce(); // no llega a buscar productos
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Sin productos para esa categoría',
        data: [],
      });
    });

    it('Responde 500 si falla la base de datos', async () => {
      em.find.mockRejectedValueOnce(new Error('db caída'));
      const res = crearRes();

      await findAll(crearReq({}), comoRes(res));

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Error al obtener productos',
      });
    });

  });

// Read
  describe('Read - findAllAdmin', () => {
    it('Devuelve todos los productos sin filtrar por activo', async () => {
      const productos = [
        { id: 'prod-1', activo: true },
        { id: 'prod-2', activo: false },
      ];
      em.find.mockResolvedValueOnce(productos);
      const res = crearRes();

      await findAllAdmin(crearReq({}), comoRes(res));

      expect(em.find).toHaveBeenCalledWith(Producto, {}, { populate: ['categoria'] });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Listado completo de productos (admin)',
        data: productos,
      });
    });

    it('Responde 500 si falla la base de datos', async () => {
      em.find.mockRejectedValueOnce(new Error('db caída'));
      const res = crearRes();

      await findAllAdmin(crearReq({}), comoRes(res));

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Error al obtener productos',
      });
    });
  });

  describe('Read - findOne', () => {
    it('Devuelve el producto activo y responde 200', async () => {
      const producto = { id: 'prod-1', nombre: 'Café', activo: true };
      em.findOneOrFail.mockResolvedValueOnce(producto);
      const res = crearRes();

      await findOne(crearReq({}, {}, { id: 'prod-1' }), comoRes(res));

      expect(em.findOneOrFail).toHaveBeenCalledWith(
        Producto,
        { id: 'prod-1', activo: true },
        { populate: ['categoria'] }
      );
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: 'Producto encontrado', data: producto });
    });

    it('Responde 404 si el producto no existe o está inactivo', async () => {
      em.findOneOrFail.mockRejectedValueOnce(new NotFoundError('no encontrado'));
      const res = crearRes();

      await findOne(crearReq({}, {}, { id: 'nada' }), comoRes(res));

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ message: 'Producto no encontrado' });
    });

    it('Responde 500 ante un error inesperado', async () => {
      em.findOneOrFail.mockRejectedValueOnce(new Error('db caída'));
      const res = crearRes();

      await findOne(crearReq({}, {}, { id: 'prod-1' }), comoRes(res));

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Error al obtener producto',
      });
    });
  });

// UPDATE 
  describe('Update - update', () => {
    it('Actualiza el producto y responde 200', async () => {
      const producto = { id: 'prod-1', nombre: 'Viejo' };
      em.findOneOrFail.mockResolvedValueOnce(producto);
      em.flush.mockResolvedValue(undefined);

      const req = crearReq({ nombre: 'Nuevo' }, {}, { id: 'prod-1' });
      const res = crearRes();
      prepararInputSanitizado(req, res);

      await update(req, comoRes(res));

      expect(em.findOneOrFail).toHaveBeenCalledWith(Producto, { id: 'prod-1' });
      expect(em.assign).toHaveBeenCalledWith(producto, { nombre: 'Nuevo' });
      expect(em.flush).toHaveBeenCalledOnce();
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: 'Producto actualizado', data: producto });
    });

    it('Convierte la categoría (string) en referencia', async () => {
      const producto = { id: 'prod-1' };
      em.findOneOrFail.mockResolvedValueOnce(producto);
      em.flush.mockResolvedValue(undefined);

      const req = crearReq({ categoria: 'cat-2' }, {}, { id: 'prod-1' });
      const res = crearRes();
      prepararInputSanitizado(req, res);

      await update(req, comoRes(res));

      expect(em.getReference).toHaveBeenCalledWith(Categoria, 'cat-2');
      expect(em.assign).toHaveBeenCalledWith(producto, { categoria: { id: 'cat-2' } });
    });

    it('Convierte la categoría (objeto { id }) en referencia', async () => {
      const producto = { id: 'prod-1' };
      em.findOneOrFail.mockResolvedValueOnce(producto);
      em.flush.mockResolvedValue(undefined);

      const req = crearReq(
        { categoria: { id: 'cat-3' } },
        {},
        { id: 'prod-1' }
      );
      const res = crearRes();
      prepararInputSanitizado(req, res);

      await update(req, comoRes(res));

      expect(em.getReference).toHaveBeenCalledWith(Categoria, 'cat-3');
      expect(em.assign).toHaveBeenCalledWith(producto, { categoria: { id: 'cat-3' } });
    });

    it('Responde 404 si el producto no existe', async () => {
      em.findOneOrFail.mockRejectedValueOnce(new NotFoundError('no encontrado'));
      const res = crearRes();
      const req = crearReq({}, {}, { id: 'nada' });
      prepararInputSanitizado(req, res);

      await update(req, comoRes(res));

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ message: 'Producto no encontrado' });
      expect(em.flush).not.toHaveBeenCalled();
    });

    it('Responde 500 ante un error inesperado', async () => {
      em.findOneOrFail.mockResolvedValueOnce({ id: 'prod-1' });
      em.flush.mockRejectedValueOnce(new Error('fallo de base de datos'));
      const res = crearRes();
      const req = crearReq({ nombre: 'X' }, {}, { id: 'prod-1' });
      prepararInputSanitizado(req, res);

      await update(req, comoRes(res));

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Error al actualizar producto',
      });
    });

    it('Falla de forma controlada si no se ejecutó el sanitizador, aunque el body lo imite', async () => {
      const req = crearReq(
        { sanitizedInput: { activo: false }, activo: false },
        {},
        { id: 'prod-1' }
      );
      const res = crearRes();

      await update(req, comoRes(res));

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ message: 'Error al actualizar producto' });
      expect(em.findOneOrFail).not.toHaveBeenCalled();
      expect(em.assign).not.toHaveBeenCalled();
      expect(em.flush).not.toHaveBeenCalled();
    });
  });

  // DELETE 
  describe('Delete - remove', () => {
    it('Hace baja lógica (activo = false) y responde 200', async () => {
      const producto = { id: 'prod-1', activo: true };
      em.findOneOrFail.mockResolvedValueOnce(producto);
      em.flush.mockResolvedValue(undefined);
      const res = crearRes();

      await remove(crearReq({}, {}, { id: 'prod-1' }), comoRes(res));

      expect(producto.activo).toBe(false);
      expect(em.flush).toHaveBeenCalledOnce();
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.send).toHaveBeenCalledWith({ message: 'Producto eliminado' });
    });

    it('Responde 404 si el producto no existe', async () => {
      em.findOneOrFail.mockRejectedValueOnce(new NotFoundError('no encontrado'));
      const res = crearRes();

      await remove(crearReq({}, {}, { id: 'nada' }), comoRes(res));

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ message: 'Producto no encontrado' });
      expect(em.flush).not.toHaveBeenCalled();
    });

    it('Responde 500 ante un error inesperado', async () => {
      em.findOneOrFail.mockResolvedValueOnce({ id: 'prod-1', activo: true });
      em.flush.mockRejectedValueOnce(new Error('fallo de base de datos'));
      const res = crearRes();

      await remove(crearReq({}, {}, { id: 'prod-1' }), comoRes(res));

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Error al eliminar producto',
      });
    });
  });

  describe('Delete - cambiarEstadoProducto', () => {
    it('Desactiva un producto activo', async () => {
      const producto = { id: 'prod-1', activo: true };
      em.findOneOrFail.mockResolvedValueOnce(producto);
      em.flush.mockResolvedValue(undefined);
      const res = crearRes();

      await cambiarEstadoProducto(crearReq({}, {}, { id: 'prod-1' }), comoRes(res));

      expect(producto.activo).toBe(false);
      expect(em.flush).toHaveBeenCalledOnce();
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Producto desactivado correctamente',
        data: producto,
      });
    });

    it('Activa un producto inactivo', async () => {
      const producto = { id: 'prod-1', activo: false };
      em.findOneOrFail.mockResolvedValueOnce(producto);
      em.flush.mockResolvedValue(undefined);
      const res = crearRes();

      await cambiarEstadoProducto(crearReq({}, {}, { id: 'prod-1' }), comoRes(res));

      expect(producto.activo).toBe(true);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Producto activado correctamente',
        data: producto,
      });
    });

    it('Responde 404 si el producto no existe', async () => {
      em.findOneOrFail.mockRejectedValueOnce(new NotFoundError('no encontrado'));
      const res = crearRes();

      await cambiarEstadoProducto(crearReq({}, {}, { id: 'nada' }), comoRes(res));

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'Producto no encontrado' })
      );
      expect(em.flush).not.toHaveBeenCalled();
    });

    it('Responde 500 ante un error inesperado', async () => {
      em.findOneOrFail.mockResolvedValueOnce({ id: 'prod-1', activo: true });
      em.flush.mockRejectedValueOnce(new Error('db caída'));
      const res = crearRes();

      await cambiarEstadoProducto(crearReq({}, {}, { id: 'prod-1' }), comoRes(res));

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Error al cambiar el estado del producto',
      });
    });
  }); });

// validación de imágenes por bytes mágicos, no se confía en el MIME declarado por el cliente
describe('Producto - Detección del tipo real de imagen', () => {
  const firmaJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const firmaPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  const firmaWebp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]);

  it('Reconoce JPEG, PNG y WebP por su firma', () => {
    expect(detectarTipoImagen(firmaJpeg)).toBe('image/jpeg');
    expect(detectarTipoImagen(firmaPng)).toBe('image/png');
    expect(detectarTipoImagen(firmaWebp)).toBe('image/webp');
  });

  it.each([
    ['un ejecutable (MZ)', Buffer.from('MZ\x90\x00')],
    ['un texto cualquiera', Buffer.from('no soy una imagen')],
    ['un buffer vacío', Buffer.alloc(0)],
    ['una cabecera JPEG truncada', Buffer.from([0xff, 0xd8])],
    ['un RIFF que no es WebP (AVI)', Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('AVI ')])],
  ])('Rechaza %s', (_descripcion, contenido) => {
    expect(detectarTipoImagen(contenido)).toBeUndefined();
  });
});

describe('Producto - Middleware de subida de imágenes', () => {
  async function enviarImagen(buffer: Buffer, mimetype: string) {
    const app = express();
    app.post('/upload', procesarImagenProducto, (_req, res) => res.sendStatus(204));
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');

    const address = server.address();
    if (!address || typeof address === 'string') {
      server.close();
      throw new Error('No se pudo iniciar el servidor de prueba.');
    }

    try {
      const form = new FormData();
      form.append('imagen', new Blob([new Uint8Array(buffer)], { type: mimetype }), 'imagen');
      const response = await fetch(`http://127.0.0.1:${address.port}/upload`, {
        method: 'POST',
        body: form,
      });
      await response.arrayBuffer();
      return response.status;
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    }
  }

  it('acepta una imagen decodificable cuyo MIME coincide', async () => {
    const imagen = await sharp({
      create: {
        width: 1,
        height: 1,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 1 },
      },
    }).png().toBuffer();

    await expect(enviarImagen(imagen, 'image/png')).resolves.toBe(204);
  });

  it('rechaza una imagen decodificable si el MIME declarado no coincide', async () => {
    const imagen = await sharp({
      create: {
        width: 1,
        height: 1,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 1 },
      },
    }).png().toBuffer();

    await expect(enviarImagen(imagen, 'image/jpeg')).resolves.toBe(400);
  });

  it('rechaza contenido que solo contiene la firma PNG', async () => {
    const firmaPngSinImagen = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    await expect(enviarImagen(firmaPngSinImagen, 'image/png')).resolves.toBe(400);
  });
});