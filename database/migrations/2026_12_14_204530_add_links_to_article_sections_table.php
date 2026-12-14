<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * A section's optional booking/visit links ("Book Now", "Visit
     * Website", …) — an ordered list of {label, url}, shown as buttons in a
     * separate box at the end of the section (see ArticleSection::links).
     */
    public function up(): void
    {
        Schema::table('article_sections', function (Blueprint $table): void {
            $table->json('links')->nullable()->after('content');
        });
    }

    public function down(): void
    {
        Schema::table('article_sections', function (Blueprint $table): void {
            $table->dropColumn('links');
        });
    }
};
