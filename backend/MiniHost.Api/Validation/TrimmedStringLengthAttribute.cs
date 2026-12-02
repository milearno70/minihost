using System.ComponentModel.DataAnnotations;

namespace MiniHost.Api.Validation;

[AttributeUsage(AttributeTargets.Property | AttributeTargets.Field | AttributeTargets.Parameter)]
public sealed class TrimmedStringLengthAttribute(int minimumLength, int maximumLength)
    : ValidationAttribute
{
    public override bool IsValid(object? value)
    {
        if (value is null)
        {
            return true;
        }

        return value is string text
            && text.Trim().Length >= minimumLength
            && text.Trim().Length <= maximumLength;
    }

    public override string FormatErrorMessage(string name) =>
        $"{name} must be between {minimumLength} and {maximumLength} characters.";
}
