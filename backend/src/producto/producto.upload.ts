import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import sharp from 'sharp';

export const directorioImagenesProducto = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../uploads/productos',
);

mkdirSync(directorioImagenesProducto, { recursive: true });

const extensionesPorTipo: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const mensajeImagenInvalida = 'La imagen debe ser JPG, PNG o WebP.';

class ImagenProductoInvalida extends Error {}

function empiezaCon(buffer: Buffer, firma: number[], desplazamiento = 0) {
  if (buffer.length < desplazamiento + firma.length) return false;
  return firma.every((byte, i) => buffer[desplazamiento + i] === byte);
}

// detecta tipo real de la imagen por sus bytes mágicos (no por el Content-Type
// declarado por el cliente). undefined -> no es ninguno
export function detectarTipoImagen(buffer: Buffer): keyof typeof extensionesPorTipo | undefined {
  if (empiezaCon(buffer, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (empiezaCon(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (
    empiezaCon(buffer, [0x52, 0x49, 0x46, 0x46]) &&
    empiezaCon(buffer, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return 'image/webp';
  }
  return undefined;
}

async function imagenEsDecodificable(buffer: Buffer): Promise<boolean> {
  try {
    await sharp(buffer, { failOn: 'error' }).toBuffer();
    return true;
  } catch (error) {
    if (error instanceof Error) return false;
    throw error;
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, callback) => {
    if (!Object.prototype.hasOwnProperty.call(extensionesPorTipo, file.mimetype)) {
      callback(new ImagenProductoInvalida(mensajeImagenInvalida));
      return;
    }

    callback(null, true);
  },
});

export function procesarImagenProducto(req: Request, res: Response, next: NextFunction) {
  upload.single('imagen')(req, res, (error?: unknown) => {
    if (!error) {
      void (async () => {
        if (req.file) {
          // el MIME declarado lo controla el cliente: se verifica contra los bytes reales
          const tipoReal = detectarTipoImagen(req.file.buffer);
          if (
            !tipoReal ||
            tipoReal !== req.file.mimetype ||
            !(await imagenEsDecodificable(req.file.buffer))
          ) {
            res.status(400).json({ message: mensajeImagenInvalida });
            return;
          }

          req.file.filename = `${randomUUID()}${extensionesPorTipo[tipoReal]}`;
          req.body.imagen = `/uploads/productos/${req.file.filename}`;
        }
        next();
      })().catch((validationError: unknown) => {
        console.error('Error al procesar la imagen del producto:', validationError);
        res.status(500).json({ message: 'No se pudo guardar la imagen del producto.' });
      });
      return;
    }

    if (error instanceof multer.MulterError) {
      const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      const message = error.code === 'LIMIT_FILE_SIZE'
        ? 'La imagen no puede superar los 5 MB.'
        : 'No se pudo procesar la imagen enviada.';
      res.status(status).json({ message });
      return;
    }

    if (error instanceof ImagenProductoInvalida) {
      res.status(400).json({ message: mensajeImagenInvalida });
      return;
    }

    console.error('Error al procesar la imagen del producto:', error);
    res.status(500).json({ message: 'No se pudo guardar la imagen del producto.' });
  });
}