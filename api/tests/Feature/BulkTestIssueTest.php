<?php

use App\Models\Candidate;
use App\Models\Test;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use OpenSpout\Common\Entity\Cell;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Writer\XLSX\Writer;

beforeEach(function () {
    $this->user = User::factory()->create();
    $this->headers = ['Authorization' => 'Bearer '.auth('api')->login($this->user)];

    $this->a = Candidate::factory()->create(['name' => 'Ali', 'employee_id' => 'E-1', 'cnic' => '35202-0000001-1']);
    $this->b = Candidate::factory()->create(['name' => 'Sara', 'employee_id' => 'E-2', 'cnic' => null]);
    $this->gone = Candidate::factory()->create(['name' => 'Gone', 'employee_id' => 'E-3', 'employment_status' => 'left', 'left_on' => now()->toDateString(), 'leaving_reason' => 'resigned']);
});

it('matches pasted employee IDs and reports the rest', function () {
    Test::create(['test_id' => 'BUSY-0001', 'candidate_name' => 'Ali', 'candidate_id' => $this->a->id, 'duration_minutes' => 10, 'status' => 'ready', 'created_at' => now(), 'expires_at' => now()->addDay()]);

    $response = $this->withHeaders($this->headers)
        ->postJson('/api/tests/bulk/resolve', ['employee_ids' => "E-1\nE-2, E-3; NOPE\tE-1"])
        ->assertOk()
        ->assertJsonCount(2, 'people')
        ->assertJsonPath('not_found', ['NOPE'])
        ->assertJsonPath('left.0.name', 'Gone')
        ->assertJsonPath('duplicates', ['E-1']);

    $people = collect($response->json('people'))->keyBy('person.employee_id');
    expect($people['E-1']['warnings'][0])->toContain('BUSY-0001')
        ->and($people['E-2']['warnings'][0])->toContain('No CNIC');
});

it('reads employee IDs from an Excel file by column name', function () {
    $path = tempnam(sys_get_temp_dir(), 'ids').'.xlsx';
    $writer = new Writer;
    $writer->openToFile($path);
    $writer->addRow(new Row([Cell::fromValue('Name'), Cell::fromValue('Employee ID')]));
    $writer->addRow(new Row([Cell::fromValue('Ali'), Cell::fromValue('E-1')]));
    $writer->addRow(new Row([Cell::fromValue('Sara'), Cell::fromValue('E-2')]));
    $writer->close();

    $this->withHeaders($this->headers)
        ->post('/api/tests/bulk/resolve', ['file' => new UploadedFile($path, 'ids.xlsx', null, null, true)], ['Accept' => 'application/json'])
        ->assertOk()
        ->assertJsonCount(2, 'people')
        ->assertJsonPath('not_found', []);
});

it('uses the first column of a CSV without an Employee ID header', function () {
    $file = UploadedFile::fake()->createWithContent('ids.csv', "Emp No\nE-2\nE-1\n");

    $this->withHeaders($this->headers)
        ->post('/api/tests/bulk/resolve', ['file' => $file], ['Accept' => 'application/json'])
        ->assertOk()
        ->assertJsonPath('people.0.person.employee_id', 'E-2')
        ->assertJsonPath('people.1.person.employee_id', 'E-1');
});

it('needs IDs or a file', function () {
    $this->withHeaders($this->headers)->postJson('/api/tests/bulk/resolve', [])->assertUnprocessable();
    $this->withHeaders($this->headers)->postJson('/api/tests/bulk/resolve', ['employee_ids' => " \n , "])->assertUnprocessable();
});
