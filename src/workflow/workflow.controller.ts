import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { WorkflowEngineService } from './workflow-engine/workflow-engine.service.js';

interface CreateInstanceBody {
  definitionId?: string; // ID de la plantilla de flujo (por defecto "approval-request")
  initialContext?: Record<string, unknown>; // Datos iniciales para el contexto de la instancia
}

interface DispatchEventBody {
  event: string; // Nombre del evento a disparar (ej. "SUBMIT", "APPROVE", "REJECT")
  payload?: Record<string, unknown>; // Datos enviados junto con el evento
}

/**
 * Controlador REST que expone los endpoints HTTP del motor de flujos.
 */
@Controller('workflow')
export class WorkflowController {
  constructor(private readonly workflowEngine: WorkflowEngineService) {}

  /**
   * Crea un trámite nuevo (`POST /workflow/instances`).
   * @param body Cuerpo con `definitionId` e `initialContext` opcionales.
   * @returns La instancia creada.
   */
  @Post('instances')
  createInstance(@Body() body: CreateInstanceBody) {
    /* Si no mandan definitionId, usa "approval-request" por defecto. */
    const definitionId = body?.definitionId ?? 'approval-request';
    const initialContext = body?.initialContext ?? {};
    return this.workflowEngine.createInstance(definitionId, initialContext);
  }

  /**
   * Consulta el estado actual y los datos guardados de una instancia (`GET /workflow/instances/:id`).
   * @param id Identificador único de la instancia.
   * @returns La instancia consultada.
   */
  @Get('instances/:id')
  getInstance(@Param('id') id: string) {
    return this.workflowEngine.getInstance(id);
  }

  /**
   * Devuelve los campos que tocan en el estado actual (`GET /workflow/instances/:id/schema`).
   * @param id Identificador único de la instancia.
   * @returns Esquema de campos del paso actual.
   */
  @Get('instances/:id/schema')
  getCurrentStepSchema(@Param('id') id: string) {
    return this.workflowEngine.getCurrentStepSchema(id);
  }

  /**
   * Dispara un evento con su payload sobre una instancia (`POST /workflow/instances/:id/events`).
   * @param id Identificador único de la instancia.
   * @param body Evento y payload a despachar.
   * @returns Instancia actualizada y registro de transición.
   */
  @Post('instances/:id/events')
  dispatchEvent(@Param('id') id: string, @Body() body: DispatchEventBody) {
    return this.workflowEngine.dispatch(id, body.event, body.payload ?? {});
  }

  /**
   * Devuelve todo el historial de cambios de estado de esa instancia (`GET /workflow/instances/:id/history`).
   * @param id Identificador único de la instancia.
   * @returns Historial de transiciones de la instancia.
   */
  @Get('instances/:id/history')
  getHistory(@Param('id') id: string) {
    return this.workflowEngine.getHistory(id);
  }
}
