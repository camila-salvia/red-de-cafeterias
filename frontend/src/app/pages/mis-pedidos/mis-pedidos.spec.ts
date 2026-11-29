import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { afterEach, vi } from 'vitest';
import { ApiService } from '../../services/api';
import { AuthService } from '../../services/auth';
import { MisPedidosComponent } from './mis-pedidos';

describe('MisPedidosComponent', () => {
  let component: MisPedidosComponent;
  let fixture: ComponentFixture<MisPedidosComponent>;
  let obtenerMisPedidos: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    obtenerMisPedidos = vi.fn(() => of({ data: [] }));

    await TestBed.configureTestingModule({
      imports: [MisPedidosComponent],
      providers: [
        provideRouter([]),
        { provide: ApiService, useValue: { obtenerMisPedidos } },
        { provide: AuthService, useValue: { usuarioIdActual: () => 'usuario-1' } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MisPedidosComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('muestra el error de carga en la UI sin registrarlo en consola', () => {
    const error = { error: { message: 'No autorizado' }, url: '/api/pedido/usuario-1' };
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    obtenerMisPedidos.mockReturnValueOnce(throwError(() => error));

    component.cargarPedidos();

    expect(component.error()).toBe('No autorizado');
    expect(component.cargando()).toBe(false);
    expect(consoleError).not.toHaveBeenCalled();
  });
});
