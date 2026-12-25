import Form from '../form';

export default function Signup() {
  return (
    <>
      <h1>Create an account</h1>
      <Form to="/api/signup" next="/welcome" button="Create account">
        <label>Full name<input name="name" required autoComplete="name" /></label>
        <label>Email<input name="email" type="email" required autoComplete="email" /></label>
        <label>Mobile<input name="phone" required autoComplete="tel" /></label>
        <label className="check"><input name="child" type="checkbox" /> I am under 18</label>
      </Form>
      <h2>Already a customer?</h2>
      <Form to="/api/login" next="/" button="Sign in">
        <label>Your email<input name="email" type="email" required /></label>
      </Form>
    </>
  );
}
