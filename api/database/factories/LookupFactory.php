<?php

namespace Database\Factories;

use App\Models\Lookup;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<Lookup>
 */
class LookupFactory extends Factory
{
    public function definition(): array
    {
        return ['type' => 'department', 'name' => fake()->unique()->word(), 'is_active' => true];
    }
}
