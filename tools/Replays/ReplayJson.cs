using System.Collections;
using System.Reflection;
using System.Runtime.CompilerServices;
using System.Text;
using System.Text.Json;
using Tactics.Rules;

namespace Replays;

/// <summary>
/// Writes rules records (commands, events and their nested records) as JSON for the web port:
/// records become objects whose first property is "type" (the record's name) followed by its data properties in camelCase
/// (primary-constructor parameters, then init properties; computed properties are left out); enums are strings;
/// PlayerId and TeamId are plain numbers; Hex is {"q","r"}; ulong is a decimal string; nulls are written; dictionaries
/// become objects with string keys, sorted so the output is deterministic.
/// </summary>
internal static class ReplayJson
{
    public static string Build(Action<Utf8JsonWriter> body, bool indented)
    {
        using var ms = new MemoryStream();
        using (var w = new Utf8JsonWriter(ms, new JsonWriterOptions { Indented = indented }))
            body(w);
        return Encoding.UTF8.GetString(ms.ToArray()).Replace("\r\n", "\n") + "\n";
    }

    public static string CamelCase(string name) => char.ToLowerInvariant(name[0]) + name[1..];

    public static void WriteValue(Utf8JsonWriter w, object? v)
    {
        switch (v)
        {
            case null: w.WriteNullValue(); return;
            case string s: w.WriteStringValue(s); return;
            case bool b: w.WriteBooleanValue(b); return;
            case int i: w.WriteNumberValue(i); return;
            case long l: w.WriteNumberValue(l); return;
            case ulong u: w.WriteStringValue(u.ToString(System.Globalization.CultureInfo.InvariantCulture)); return;
            case Enum e: w.WriteStringValue(e.ToString()); return;
            case PlayerId p: w.WriteNumberValue(p.Index); return;
            case TeamId t: w.WriteNumberValue(t.Index); return;
            case Hex h:
                w.WriteStartObject();
                w.WriteNumber("q", h.Q);
                w.WriteNumber("r", h.R);
                w.WriteEndObject();
                return;
            case IDictionary d:
                WriteDictionary(w, d);
                return;
            case IEnumerable seq:
                w.WriteStartArray();
                foreach (var item in seq) WriteValue(w, item);
                w.WriteEndArray();
                return;
            default:
                if (v.GetType().IsPrimitive || v is decimal)
                    throw new InvalidOperationException($"ReplayJson has no case for {v.GetType().Name}; add one rather than writing it as a record.");
                WriteRecord(w, v);
                return;
        }
    }

    private static string KeyText(object key) => key switch
    {
        PlayerId p => p.Index.ToString(System.Globalization.CultureInfo.InvariantCulture),
        TeamId t => t.Index.ToString(System.Globalization.CultureInfo.InvariantCulture),
        _ => key.ToString()!,
    };

    private static void WriteDictionary(Utf8JsonWriter w, IDictionary d)
    {
        var entries = new List<(object Key, object? Value)>();
        foreach (DictionaryEntry e in d) entries.Add((e.Key, e.Value));
        entries.Sort((a, b) => a.Key switch
        {
            PlayerId pa => pa.Index.CompareTo(((PlayerId)b.Key).Index),
            TeamId ta => ta.Index.CompareTo(((TeamId)b.Key).Index),
            _ => string.CompareOrdinal(KeyText(a.Key), KeyText(b.Key)),
        });
        w.WriteStartObject();
        foreach (var (key, value) in entries)
        {
            w.WritePropertyName(KeyText(key));
            WriteValue(w, value);
        }
        w.WriteEndObject();
    }

    private static readonly Dictionary<Type, PropertyInfo[]> DataProps = new();

    /// <summary>A record's data: its primary-constructor parameters in order, then its init-only properties.</summary>
    private static PropertyInfo[] PropsOf(Type t)
    {
        if (DataProps.TryGetValue(t, out var cached)) return cached;
        var ctor = t.GetConstructors(BindingFlags.Public | BindingFlags.Instance)
            .Where(c => !(c.GetParameters().Length == 1 && c.GetParameters()[0].ParameterType == t))
            .OrderByDescending(c => c.GetParameters().Length).First();
        var props = new List<PropertyInfo>();
        foreach (var p in ctor.GetParameters())
            props.Add(t.GetProperty(p.Name!, BindingFlags.Public | BindingFlags.Instance | BindingFlags.IgnoreCase)
                ?? throw new InvalidOperationException($"{t.Name} has no property for constructor parameter {p.Name}."));
        foreach (var p in t.GetProperties(BindingFlags.Public | BindingFlags.Instance | BindingFlags.DeclaredOnly))
        {
            if (props.Contains(p) || p.Name == "EqualityContract") continue;
            var setter = p.SetMethod;
            if (setter is null) continue;
            bool isInit = setter.ReturnParameter.GetRequiredCustomModifiers().Contains(typeof(IsExternalInit));
            if (isInit) props.Add(p);
        }
        return DataProps[t] = props.ToArray();
    }

    private static void WriteRecord(Utf8JsonWriter w, object v)
    {
        var t = v.GetType();
        w.WriteStartObject();
        w.WriteString("type", t.Name);
        foreach (var p in PropsOf(t))
        {
            w.WritePropertyName(CamelCase(p.Name));
            WriteValue(w, p.GetValue(v));
        }
        w.WriteEndObject();
    }
}
