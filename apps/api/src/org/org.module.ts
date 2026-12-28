import { Module } from '@nestjs/common';
import { DepartmentsService } from './departments.service';
import { DepartmentsController } from './departments.controller';
import { TeamsService } from './teams.service';
import { TeamsController } from './teams.controller';
import { EmployeesService } from './employees.service';
import { EmployeesController } from './employees.controller';

@Module({
  controllers: [DepartmentsController, TeamsController, EmployeesController],
  providers: [DepartmentsService, TeamsService, EmployeesService],
  exports: [DepartmentsService, TeamsService, EmployeesService],
})
export class OrgModule {}
