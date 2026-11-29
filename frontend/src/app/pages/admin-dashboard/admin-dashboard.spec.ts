import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { ApiService } from '../../services/api';

import { AdminDashboard } from './admin-dashboard';

describe('AdminDashboard', () => {
  let component: AdminDashboard;
  let fixture: ComponentFixture<AdminDashboard>;
  let getCategorias: ReturnType<typeof vi.fn>;
  let getProductosAdmin: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    getCategorias = vi.fn(() => of({ data: [] }));
    getProductosAdmin = vi.fn(() => of({ data: [] }));

    await TestBed.configureTestingModule({
      imports: [AdminDashboard],
      providers: [{
        provide: ApiService,
        useValue: {
          getCategorias,
          getProductosAdmin,
          getMetodosPagoAdmin: () => of({ data: [] }),
        },
      }],
    }).compileComponents();

    fixture = TestBed.createComponent(AdminDashboard);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('muestra el mensaje del servidor al fallar la carga de categorías', () => {
    getCategorias.mockReturnValueOnce(throwError(() => ({
      error: { message: 'Acceso denegado' },
    })));

    component.cargarCategorias();

    expect(component.error()).toBe('Acceso denegado');
  });

  it('muestra el mensaje del servidor al fallar la carga de productos', () => {
    getProductosAdmin.mockReturnValueOnce(throwError(() => ({
      error: { message: 'Sesión vencida' },
    })));

    component.cargarProductos();

    expect(component.error()).toBe('Sesión vencida');
  });
});
