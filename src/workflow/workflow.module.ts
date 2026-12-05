import { Module, OnModuleInit } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { WorkflowEngineService } from './workflow-engine/workflow-engine.service.js';
import { WorkflowController } from './workflow.controller.js';
import { APPROVAL_REQUEST_FLOW } from './flows/approval-request.flow.js';
import { SUPPORT_TICKET_FLOW } from './flows/support-ticket.flow.js';
import {
  WorkflowInstanceSchema,
  WorkflowInstanceSchemaEntity,
} from './schemas/workflow-instance.schema.js';
import {
  TransitionLogSchema,
  TransitionLogSchemaEntity,
} from './schemas/transition-log.schema.js';

@Module({
  imports: [
    /* Registramos los modelos de Mongoose para instancias y bitácora de transiciones. */
    MongooseModule.forFeature([
      {
        name: WorkflowInstanceSchemaEntity.name,
        schema: WorkflowInstanceSchema,
      },
      {
        name: TransitionLogSchemaEntity.name,
        schema: TransitionLogSchema,
      },
    ]),
  ],
  controllers: [WorkflowController],
  providers: [WorkflowEngineService],
  exports: [WorkflowEngineService],
})
export class WorkflowModule implements OnModuleInit {
  constructor(private readonly workflowEngine: WorkflowEngineService) {}

  /**
   * Registra las plantillas de flujo disponibles cuando el módulo se inicializa.
   * @returns Nada (`void`).
   */
  onModuleInit(): void {
    this.workflowEngine.registerDefinition(APPROVAL_REQUEST_FLOW);
    this.workflowEngine.registerDefinition(SUPPORT_TICKET_FLOW);
  }
}
