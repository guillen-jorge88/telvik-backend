import { Module, OnModuleInit } from '@nestjs/common';
import { WorkflowEngineService } from './workflow-engine/workflow-engine.service.js';
import { WorkflowController } from './workflow.controller.js';
import { APPROVAL_REQUEST_FLOW } from './flows/approval-request.flow.js';

@Module({
  controllers: [WorkflowController],
  providers: [WorkflowEngineService],
  exports: [WorkflowEngineService],
})
export class WorkflowModule implements OnModuleInit {
  constructor(private readonly workflowEngine: WorkflowEngineService) {}
  
  onModuleInit(): void {
    this.workflowEngine.registerDefinition(APPROVAL_REQUEST_FLOW);
  }
}
