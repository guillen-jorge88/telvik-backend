import { describe, it, expect, beforeEach } from 'vitest';
import { Test } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';

import { WorkflowEngineService } from './workflow-engine.service.js';
import { APPROVAL_REQUEST_FLOW } from '../flows/approval-request.flow.js';

/**
 * Suite de pruebas unitarias para verificar el comportamiento del motor de flujos.
 */
describe('WorkflowEngineService', () => {
  let engine: WorkflowEngineService;

  beforeEach(async () => {
    /*
     * Armamos un módulo de prueba limpio antes de cada "it(...)" para que
     * las instancias o registros de un test no contaminen a los demás.
     */
    const moduleRef = await Test.createTestingModule({
      providers: [WorkflowEngineService],
    }).compile();

    engine = moduleRef.get<WorkflowEngineService>(WorkflowEngineService);
    engine.registerDefinition(APPROVAL_REQUEST_FLOW);
  });

  it('debe crear una instancia en DRAFT y devolver el esquema de campos del paso', () => {
    const instance = engine.createInstance(APPROVAL_REQUEST_FLOW.id);

    expect(instance.currentState).toBe('DRAFT');
    expect(instance.definitionId).toBe('approval-request');

    const schema = engine.getCurrentStepSchema(instance.id);
    expect(schema.map((field) => field.name)).toEqual(['title', 'amount']);
  });

  it('debe completar el flujo DRAFT -> SUBMITTED -> APPROVED y registrar el historial', () => {
    const instance = engine.createInstance(APPROVAL_REQUEST_FLOW.id);

    /* 1. Enviamos la solicitud con título y monto válido (> 0). */
    const afterSubmit = engine.dispatch(instance.id, 'SUBMIT', {
      title: 'Compra de licencia',
      amount: 150,
    });
    expect(afterSubmit.instance.currentState).toBe('SUBMITTED');
    expect(afterSubmit.instance.context.title).toBe('Compra de licencia');

    /* 2. Aprobamos la solicitud indicando quién revisó. */
    const afterApprove = engine.dispatch(instance.id, 'APPROVE', {
      reviewer: 'Ana Pérez',
    });
    expect(afterApprove.instance.currentState).toBe('APPROVED');

    /* 3. Verificamos que la bitácora guardó ambos movimientos en orden. */
    const history = engine.getHistory(instance.id);
    expect(history).toHaveLength(2);
    expect(history[0]).toMatchObject({
      fromState: 'DRAFT',
      toState: 'SUBMITTED',
      event: 'SUBMIT',
    });
    expect(history[1]).toMatchObject({
      fromState: 'SUBMITTED',
      toState: 'APPROVED',
      event: 'APPROVE',
    });
  });

  it('debe bloquear eventos adicionales cuando la instancia ya está en un estado final', () => {
    const instance = engine.createInstance(APPROVAL_REQUEST_FLOW.id);

    /* Llevamos la instancia hasta APPROVED (un estado final). */
    engine.dispatch(instance.id, 'SUBMIT', {
      title: 'Compra de licencia',
      amount: 150,
    });
    engine.dispatch(instance.id, 'APPROVE', {
      reviewer: 'Ana Pérez',
    });

    /* Como ya terminó el flujo, intentar despachar otro evento debe lanzar BadRequestException. */
    expect(() =>
      engine.dispatch(instance.id, 'REJECT', {
        reviewer: 'Carlos López',
      }),
    ).toThrow(BadRequestException);

    /* Confirmamos además que la instancia se mantuvo en APPROVED. */
    expect(engine.getInstance(instance.id).currentState).toBe('APPROVED');
  });

  it('debe bloquear SUBMIT si un campo llega con un tipo distinto al de StepFieldSchema', () => {
    const instance = engine.createInstance(APPROVAL_REQUEST_FLOW.id);

    /* Enviamos `amount` como string ("250") cuando el esquema pide `number`. */
    expect(() =>
      engine.dispatch(instance.id, 'SUBMIT', {
        title: 'Compra de micrófono',
        amount: '250',
      }),
    ).toThrow(BadRequestException);

    /* La instancia no debe cambiar de estado si la validación falla. */
    expect(engine.getInstance(instance.id).currentState).toBe('DRAFT');
  });

  it('debe bloquear SUBMIT si faltan campos obligatorios o si el monto no es mayor que 0', () => {
    const instance = engine.createInstance(APPROVAL_REQUEST_FLOW.id);

    /* Falta "amount" -> debe lanzar BadRequestException. */
    expect(() =>
      engine.dispatch(instance.id, 'SUBMIT', {
        title: 'Solicitud incompleta',
      }),
    ).toThrow(BadRequestException);

    /* Monto en 0 -> falla la regla "guard" -> debe lanzar BadRequestException. */
    expect(() =>
      engine.dispatch(instance.id, 'SUBMIT', {
        title: 'Monto inválido',
        amount: 0,
      }),
    ).toThrow(BadRequestException);
  });

  it('debe rechazar un evento no permitido en el estado actual', () => {
    const instance = engine.createInstance(APPROVAL_REQUEST_FLOW.id);

    /* Estando en DRAFT no se puede ejecutar APPROVE directamente. */
    expect(() =>
      engine.dispatch(instance.id, 'APPROVE', { reviewer: 'Admin' }),
    ).toThrow(BadRequestException);
  });

  it('debe lanzar NotFoundException si la instancia no existe', () => {
    expect(() => engine.getInstance('id-inexistente')).toThrow(
      NotFoundException,
    );
  });
});
