import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { WorkflowEngineService } from './workflow-engine/workflow-engine.service.js';

// Tipamos localmente las formas esperadas del body para que TypeScript nos ayude.
interface CreateInstanceBody {
  definitionId?: string;
  initialContext?: Record<string, unknown>;
}

interface DispatchEventBody {
  event: string;
  payload?: Record<string, unknown>;
}

@Controller('workflow')
export class WorkflowController {
  constructor(private readonly workflowEngine: WorkflowEngineService) {}

  // POST /workflow/instances
  // Crea un trámite nuevo. Si no mandan definitionId, usa "approval-request" por defecto.
  @Post('instances')
  createInstance(@Body() body: CreateInstanceBody) {
    const definitionId = body?.definitionId ?? 'approval-request';
    const initialContext = body?.initialContext ?? {};
    return this.workflowEngine.createInstance(definitionId, initialContext);
  }

  // GET /workflow/instances/:id
  // Consulta el estado actual y los datos guardados de una instancia.
  @Get('instances/:id')
  getInstance(@Param('id') id: string) {
    return this.workflowEngine.getInstance(id);
  }

  // GET /workflow/instances/:id/schema
  // Devuelve los campos que tocan en el estado actual (muy útil luego para Angular).
  @Get('instances/:id/schema')
  getCurrentStepSchema(@Param('id') id: string) {
    return this.workflowEngine.getCurrentStepSchema(id);
  }

  // POST /workflow/instances/:id/events
  // Dispara un evento (como "SUBMIT", "APPROVE" o "REJECT") con su payload.
  @Post('instances/:id/events')
  dispatchEvent(
    @Param('id') id: string,
    @Body() body: DispatchEventBody,
  ) {
    return this.workflowEngine.dispatch(id, body.event, body.payload ?? {});
  }

  // GET /workflow/instances/:id/history
  // Devuelve todo el historial de cambios de estado de esa instancia.
  @Get('instances/:id/history')
  getHistory(@Param('id') id: string) {
    return this.workflowEngine.getHistory(id);
  }
}