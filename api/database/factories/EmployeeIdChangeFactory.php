<?php

namespace Database\Factories;

use App\Models\Candidate;
use App\Models\EmployeeIdChange;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<EmployeeIdChange>
 */
class EmployeeIdChangeFactory extends Factory
{
    public function definition(): array
    {
        return [
            'candidate_id' => Candidate::factory(),
            'old_employee_id' => null,
            'new_employee_id' => 'EMP-'.fake()->unique()->numerify('####'),
            'reason' => 'Hired',
            'changed_at' => now(),
        ];
    }
}
