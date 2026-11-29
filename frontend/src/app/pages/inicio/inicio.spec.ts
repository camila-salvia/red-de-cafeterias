import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { afterEach, vi } from 'vitest';
import { ApiService } from '../../services/api';
import { AuthService } from '../../services/auth';
import { CartService } from '../../services/cart';

import { InicioComponent } from './inicio';

describe('Inicio', () => {
  let component: InicioComponent;
  let fixture: ComponentFixture<InicioComponent>;
  let getProductos: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    getProductos = vi.fn(() => of({ data: [] }));

    await TestBed.configureTestingModule({
      imports: [InicioComponent],
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: { getProductos } },
        { provide: AuthService, useValue: { esAdmin: () => false, estaAutenticado: () => false } },
        { provide: CartService, useValue: { agregarProducto: vi.fn() } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(InicioComponent);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('muestra un mensaje amigable y registra el error técnico al fallar la carga', () => {
    const error = new Error('Http failure response for http://localhost:3000/api/producto: 500 OK');
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    getProductos.mockReturnValueOnce(throwError(() => error));

    component.cargarProductos();

    expect(component.errorMsg()).toBe('No pudimos cargar los productos, intentá más tarde');
    expect(consoleError).toHaveBeenCalledWith('Error al cargar productos:', error);
  });
});
