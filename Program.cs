using System.Text;
using System.Text.Json;
using Bogus;

var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();

app.UseDefaultFiles();
app.UseStaticFiles();

var localesPath = Path.Combine(app.Environment.ContentRootPath, "Data", "locales.json");
var localesJson = await File.ReadAllTextAsync(localesPath);
var locales = JsonSerializer.Deserialize<Dictionary<string, LocaleConfig>>(
    localesJson,
    new JsonSerializerOptions { PropertyNameCaseInsensitive = true }
) ?? throw new InvalidOperationException("Could not load Data/locales.json");

app.MapGet("/api/locales", () =>
    Results.Ok(locales.Select(kv => new { code = kv.Key, label = kv.Value.Label })));

app.MapGet("/api/movies", (
    string? locale,
    long? seed,
    int page = 1,
    int pageSize = 20,
    double likes = 3.5,
    double reviews = 2.5,
    string mode = "table") =>
{
    var localeKey = !string.IsNullOrWhiteSpace(locale) && locales.ContainsKey(locale)
        ? locale
        : "en-US";
    var cfg = locales[localeKey];

    long baseSeed = seed ?? 589334230001L;
    page = Math.Max(1, page);
    pageSize = Math.Clamp(pageSize, 1, 50);
    likes = Math.Clamp(likes, 0.0, 10.0);
    reviews = Math.Clamp(reviews, 0.0, 10.0);

    ulong pageSeed = MixSeed(CombineMad(baseSeed, page, localeKey));
    var items = new List<MovieDto>(pageSize);
    int startIndex = (page - 1) * pageSize + 1;

    for (int i = 0; i < pageSize; i++)
    {
        int seqIndex = startIndex + i;
        ulong itemSeed = MixSeed(pageSeed ^ ((ulong)(uint)seqIndex * 0x9E3779B97F4A7C15UL));

        var coreRng = new SplitMix64(itemSeed);
        var faker = new Faker(cfg.BogusLocale)
        {
            Random = new BogusRngAdapter(coreRng)
        };

        string prefix = cfg.TitlePrefixes[coreRng.NextInt(cfg.TitlePrefixes.Length)];
        string noun = cfg.TitleNouns[coreRng.NextInt(cfg.TitleNouns.Length)];
        string suffix = cfg.TitleSuffixes[coreRng.NextInt(cfg.TitleSuffixes.Length)];
        string title = coreRng.NextDouble() < 0.35 ? $"{prefix} {noun}" : $"{prefix} {noun}: {suffix}";

        int actorCount = 2 + coreRng.NextInt(3);
        var cast = Enumerable.Range(0, actorCount)
            .Select(_ => faker.Name.FullName())
            .ToArray();

        int year = 1978 + coreRng.NextInt(49);
        string genre = cfg.Genres[coreRng.NextInt(cfg.Genres.Length)];
        string tagline = cfg.Taglines[coreRng.NextInt(cfg.Taglines.Length)];
        string director = faker.Name.FullName();

        var trailer = BuildTrailerSpec(coreRng, title, genre, cast, tagline);

        var likesRng = new SplitMix64(MixSeed(itemSeed ^ 0xA5A5A5A5A5A5A5A5UL));
        int likeCount = SampleFractional(likesRng, likes);

        var reviewsRng = new SplitMix64(MixSeed(itemSeed ^ 0x5A5A5A5A5A5A5A5AUL));
        int reviewCount = SampleFractional(reviewsRng, reviews);
        var reviewList = new List<ReviewDto>(reviewCount);

        for (int r = 0; r < reviewCount; r++)
        {
            var rFaker = new Faker(cfg.BogusLocale) { Random = new BogusRngAdapter(reviewsRng) };
            string tpl = cfg.ReviewTemplates[reviewsRng.NextInt(cfg.ReviewTemplates.Length)];
            string critic = cfg.Critics[reviewsRng.NextInt(cfg.Critics.Length)];
            string actor = cast[reviewsRng.NextInt(cast.Length)];
            string comment = tpl
                .Replace("{title}", title)
                .Replace("{genre}", genre)
                .Replace("{actor}", actor)
                .Replace("{critic}", critic)
                .Replace("{author}", rFaker.Name.FullName());

            double rating = Math.Round(1.0 + reviewsRng.NextDouble() * 4.0, 1);
            reviewList.Add(new ReviewDto(critic, rating, comment));
        }

        items.Add(new MovieDto(
            seqIndex,
            title,
            cast,
            director,
            year,
            genre,
            likeCount,
            reviewCount,
            reviewList,
            trailer
        ));
    }

    return Results.Ok(new
    {
        locale = localeKey,
        seed = baseSeed,
        page,
        pageSize,
        mode,
        items
    });
});

app.Run();

static long CombineMad(long seed, int page, string locale)
{
    ulong localeHash = Fnv1a(locale);
    unchecked
    {
        return (long)((ulong)seed * 1103515245UL + (ulong)page * 12345UL + (localeHash & 0xFFFFUL));
    }
}

static ulong MixSeed(ulong x)
{
    x += 0x9E3779B97F4A7C15UL;
    x = (x ^ (x >> 30)) * 0xBF58476D1CE4E5B9UL;
    x = (x ^ (x >> 27)) * 0x94D049BB133111EBUL;
    return x ^ (x >> 31);
}

static ulong Fnv1a(string text)
{
    ulong hash = 14695981039346656037UL;
    foreach (byte b in Encoding.UTF8.GetBytes(text))
    {
        hash ^= b;
        hash *= 1099511628211UL;
    }
    return hash;
}

static int SampleFractional(SplitMix64 rng, double avg)
{
    int baseCount = (int)Math.Floor(avg);
    if (rng.NextDouble() < (avg - baseCount))
        baseCount++;
    return Math.Clamp(baseCount, 0, 10);
}

static TrailerSpec BuildTrailerSpec(SplitMix64 rng, string title, string genre, string[] cast, string tagline)
{
    string[] palettes = ["amber-teal", "crimson-slate", "emerald-noir", "gold-cobalt", "violet-steel"];
    string[] transitions = ["crossfade", "wipe-left", "flash-cut", "iris-zoom"];

    string palette = palettes[rng.NextInt(palettes.Length)];
    int durationSec = 6 + rng.NextInt(5);
    double tempoBpm = Math.Round(92 + rng.NextDouble() * 38, 1);
    int rootMidi = 45 + rng.NextInt(13);

    var scenes = new List<TrailerSceneDto>(4);
    for (int s = 0; s < 4; s++)
    {
        scenes.Add(new TrailerSceneDto(
            SceneIndex: s,
            ZoomStart: Math.Round(1.0 + rng.NextDouble() * 0.25, 2),
            ZoomEnd: Math.Round(1.18 + rng.NextDouble() * 0.35, 2),
            Speed: Math.Round(0.85 + rng.NextDouble() * 0.45, 2),
            HueShift: rng.NextInt(360),
            Contrast: Math.Round(1.05 + rng.NextDouble() * 0.35, 2),
            Transition: transitions[rng.NextInt(transitions.Length)],
            Caption: s == 0 ? tagline : (s == 3 ? title : cast[s % cast.Length])
        ));
    }

    return new TrailerSpec(
        durationSec,
        palette,
        cast.FirstOrDefault() ?? "Lead",
        tagline,
        genre,
        tempoBpm,
        rootMidi,
        scenes
    );
}

sealed class SplitMix64(ulong state)
{
    private ulong _state = state;

    public ulong NextU64()
    {
        _state += 0x9E3779B97F4A7C15UL;
        ulong z = _state;
        z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9UL;
        z = (z ^ (z >> 27)) * 0x94D049BB133111EBUL;
        return z ^ (z >> 31);
    }

    public double NextDouble() => (NextU64() >> 11) * (1.0 / (1UL << 53));
    public int NextInt(int maxExclusive) => maxExclusive <= 0 ? 0 : (int)(NextU64() % (ulong)maxExclusive);
}

sealed class BogusRngAdapter(SplitMix64 rng) : Bogus.Randomizer
{
    public override int Number(int min, int max) => min + rng.NextInt(max - min + 1);
    public override uint UUint() => (uint)(rng.NextU64() & 0xFFFFFFFFUL);
    public override ulong ULong() => rng.NextU64();
    public override double Double(double min = 0.0, double max = 1.0) => min + (max - min) * rng.NextDouble();
    protected override int Generatenuint(int min, int max) => Number(min, max);
}

record LocaleConfig(
    string Label,
    string BogusLocale,
    string[] Genres,
    string[] TitlePrefixes,
    string[] TitleNouns,
    string[] TitleSuffixes,
    string[] Taglines,
    string[] ReviewTemplates,
    string[] Critics
);

record ReviewDto(string Author, double Rating, string Comment);

record TrailerSceneDto(
    int SceneIndex,
    double ZoomStart,
    double ZoomEnd,
    double Speed,
    int HueShift,
    double Contrast,
    string Transition,
    string Caption
);

record TrailerSpec(
    int DurationSec,
    string Palette,
    string LeadActor,
    string Tagline,
    string Genre,
    double TempoBpm,
    int RootMidi,
    List<TrailerSceneDto> Scenes
);

record MovieDto(
    int Index,
    string Title,
    string[] Cast,
    string Director,
    int Year,
    string Genre,
    int Likes,
    int ReviewCount,
    List<ReviewDto> Reviews,
    TrailerSpec Trailer
);
