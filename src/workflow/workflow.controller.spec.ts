import { describe, it, expect, beforeEach } from 'vitest';
import { Test } from '@nestjs/testing';

/*
 * Importamos el controlador y el servicio que necesita para funcionar.
 * Recuerda ".js" al final porque el proyecto usa ESM.
 */
import { WorkflowController } from './workflow.controller.js';
import { WorkflowEngineService } from './workflow-engine/workflow-engine.service.js';
import { APPROVAL_REQUEST_FLOW } from './flows/approval-request.flow.js';

/**
 * Suite de pruebas unitarias para verificar la delegación de rutas en `WorkflowController`.
 */
describe('WorkflowController', () => {
  let controller: WorkflowController;
  let engine: WorkflowEngineService;

  beforeEach(async () => {
    /*
     * Creamos un módulo de prueba que incluya TANTO el controlador como el servicio
     * que este necesita inyectar en su constructor.
     */
    const moduleRef = await Test.createTestingModule({
      controllers: [WorkflowController],
      providers: [WorkflowEngineService],
    }).compile();

    controller = moduleRef.get<WorkflowController>(WorkflowController);
    engine = moduleRef.get<WorkflowEngineService>(WorkflowEngineService);

    /* Registramos el flujo para poder probar endpoints de instancias y eventos. */
    engine.registerDefinition(APPROVAL_REQUEST_FLOW);
  });

  it('debe estar definido', () => {
    expect(controller).toBeDefined();
  });

  it('debe crear una instancia en DRAFT y permitir despachar SUBMIT', () => {
    /* Simulamos una petición POST /workflow/instances. */
    const created = controller.createInstance({
      definitionId: APPROVAL_REQUEST_FLOW.id,
    });
    expect(created.currentState).toBe('DRAFT');

    /* Simulamos una petición POST /workflow/instances/:id/events con el evento SUBMIT. */
    const result = controller.dispatchEvent(created.id, {
      event: 'SUBMIT',
      payload: {
        title: 'Compra de micrófono',
        amount: 250,
      },
    });

    expect(result.instance.currentState).toBe('SUBMITTED');
  });
});
