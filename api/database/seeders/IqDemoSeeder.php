<?php

namespace Database\Seeders;

use App\Models\Candidate;
use App\Models\Category;
use App\Models\Question;
use App\Models\TestProfile;
use App\Services\TestGenerationService;
use Illuminate\Database\Seeder;

/**
 * Demo data for manually trying the candidate flow: 12 IQ MCQs, a 10-question IQ profile,
 * and one ready test per demo candidate. Safe to re-run (questions are matched by text;
 * each run issues fresh tests).
 *
 *   php artisan db:seed --class=IqDemoSeeder
 */
class IqDemoSeeder extends Seeder
{
    /** @var array<int, array{0: string, 1: array<string, string>, 2: string}> [text, options, correct] */
    private const QUESTIONS = [
        ['What comes next in the sequence: 2, 6, 12, 20, 30, ?', ['A' => '36', 'B' => '40', 'C' => '42', 'D' => '44'], 'C'],
        ['Which number is the odd one out: 3, 5, 11, 14, 17, 23?', ['A' => '5', 'B' => '14', 'C' => '17', 'D' => '23'], 'B'],
        ['If all Bloops are Razzies and all Razzies are Lazzies, then all Bloops are definitely:', ['A' => 'Lazzies', 'B' => 'Not Lazzies', 'C' => 'Some Razzies only', 'D' => 'Cannot be determined'], 'A'],
        ['BOOK is to READ as FORK is to:', ['A' => 'Kitchen', 'B' => 'Eat', 'C' => 'Spoon', 'D' => 'Metal'], 'B'],
        ['A clock shows 3:00. What is the angle between the hour and minute hands?', ['A' => '45°', 'B' => '60°', 'C' => '90°', 'D' => '120°'], 'C'],
        ['What comes next: J, F, M, A, M, J, J, ?', ['A' => 'A', 'B' => 'S', 'C' => 'J', 'D' => 'O'], 'A'],
        ['A bat and a ball cost 110 in total. The bat costs 100 more than the ball. How much does the ball cost?', ['A' => '10', 'B' => '5', 'C' => '15', 'D' => '1'], 'B'],
        ['If CAT is coded as DBU, how is DOG coded?', ['A' => 'EPH', 'B' => 'CNF', 'C' => 'EOH', 'D' => 'DPH'], 'A'],
        ['Which word does NOT belong: Apple, Banana, Carrot, Mango?', ['A' => 'Apple', 'B' => 'Banana', 'C' => 'Carrot', 'D' => 'Mango'], 'C'],
        ['5 machines take 5 minutes to make 5 widgets. How long would 100 machines take to make 100 widgets?', ['A' => '100 minutes', 'B' => '20 minutes', 'C' => '5 minutes', 'D' => '1 minute'], 'C'],
        ['Sara is taller than Ali. Ali is taller than Bilal. Who is the shortest?', ['A' => 'Sara', 'B' => 'Ali', 'C' => 'Bilal', 'D' => 'Cannot be determined'], 'C'],
        ['What is the next number: 1, 1, 2, 3, 5, 8, 13, ?', ['A' => '18', 'B' => '20', 'C' => '21', 'D' => '26'], 'C'],
    ];

    public function run(TestGenerationService $generator): void
    {
        $iq = Category::updateOrCreate(['name' => 'IQ'], ['is_active' => true]);

        foreach (self::QUESTIONS as [$text, $options, $correct]) {
            $question = Question::updateOrCreate(
                ['category_id' => $iq->id, 'text' => $text],
                ['type' => 'mcq', 'marks' => 1, 'is_active' => true],
            );

            foreach ($options as $label => $optionText) {
                $question->options()->updateOrCreate(
                    ['label' => $label],
                    ['text' => $optionText, 'is_correct' => $label === $correct],
                );
            }
        }

        $profile = TestProfile::updateOrCreate(
            ['name' => 'IQ Assessment (10 Questions)'],
            ['duration_minutes' => 15],
        );
        $profile->categories()->delete();
        $profile->categories()->create(['category_id' => $iq->id, 'question_count' => 10]);

        $candidates = [
            ['name' => 'Ahmed Ali', 'cnic' => '35202-1234567-1', 'email' => 'ahmed@example.com', 'phone' => '0300-1234567'],
            ['name' => 'Sara Khan', 'cnic' => '35202-7654321-2', 'email' => 'sara@example.com', 'phone' => '0301-7654321'],
            ['name' => 'Usman Malik', 'cnic' => '35202-1111111-3', 'email' => 'usman@example.com', 'phone' => '0302-1111111'],
        ];

        $issued = [];
        foreach ($candidates as $data) {
            $candidate = Candidate::updateOrCreate(['cnic' => $data['cnic']], $data);

            $test = $generator->generateFromProfile($profile->load('categories'), $candidate->name, $candidate->cnic, $candidate->id);
            // Demo tests stay startable for a week instead of the normal 1-hour start window.
            $test->update(['expires_at' => now()->addWeek()]);

            $issued[] = [$test->test_id, $candidate->name];
        }

        $this->command?->table(['Test ID', 'Candidate'], $issued);
    }
}
